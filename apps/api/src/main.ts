import "reflect-metadata";
import { NestFactory } from "@nestjs/core";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { ZodValidationPipe } from "nestjs-zod";
import { assertDriversConfiguredForBoot } from "@yourtal/drivers/driver-mode";
import { AppModule } from "./app.module";
import { loadAppConfig } from "./config/app-config";
import { assertPaySimAllowed } from "@yourtal/paysim/gate";
import { mountPaySim } from "./paysim/mount-paysim";
import { mountOidc } from "./modules/oidc/mount-oidc";
import { OIDC_RUNTIME } from "./modules/oidc/oidc-runtime";
import type { OidcRuntime } from "./modules/oidc/oidc-runtime";
import { mountSpambankMail } from "./modules/spambank/proxy/mount-spambank-mail";
import { mountSpambankOptout } from "./modules/spambank/autoreply/mount-optout";
import type { OptoutContext } from "./modules/spambank/autoreply/mount-optout";
import { mountSpambankReach } from "./modules/spambank/reach/mount-reach";
import type { ReachContext } from "./modules/spambank/reach/mount-reach";
import { mountAssistant } from "./modules/assistant/mount";
import { assistantConfigFrom } from "./config/assistant-config";
import {
  SPAMBANK_OPTOUT_CONTEXT,
  SPAMBANK_REACH_CONTEXT,
} from "./modules/spambank/spambank.tokens";
import { SPAMBANK_PROXY_CONTEXT } from "./modules/spambank/proxy/spambank-mail.module";
import type { ProxyContext } from "./modules/spambank/proxy/proxy-context";
import { TRUSTED_PROXIES } from "./shared/http/trusted-proxies";

/**
 * NestJS on Fastify (docs/13b section 7, docs/15) — no Express middleware,
 * no `@types/express` anywhere in this tree. `ZodValidationPipe` is
 * registered exactly once, globally, so a new controller cannot forget it
 * (docs/13b section 3) — DTOs opt in by extending `createZodDto`.
 *
 * This DOES boot and bind to a live Cerbos sidecar and Postgres — the
 * docker-compose stack in `docker-compose.yml` provides both on the 26xxx
 * loopback ports `env.schema.ts` defaults to. The claim that neither existed
 * in this environment was true only until they were provisioned; it is
 * false now and was left uncorrected, which is its own small lesson about
 * comments that record a snapshot instead of an invariant. `GET /api/health`
 * (`shared/health/health.controller.ts`) is what proves both are reachable
 * on any given boot, rather than a comment asserting it once.
 */
async function bootstrap(): Promise<void> {
  const config = loadAppConfig();
  // 5.1.e / F106: the payment simulation impersonates Stripe, so it must never
  // run where real money could be expected. Refused before anything else boots.
  if (config.paysim?.enabled === true) assertPaySimAllowed(config.appEnv);
  // 2.3.b: refuses to start on APP_ENV=staging unless every external driver
  // (packages/drivers/src/boundary.ts) is simulated — before anything else
  // boots, same reasoning as the ordinary misconfiguration check it wraps
  // (packages/drivers/src/driver-mode.ts): a half-booted app is worse than
  // one that never started.
  assertDriversConfiguredForBoot(process.env, config.appEnv);
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    // 1.5.e: `trustProxy` — every real deployment of this app runs behind
    // Helios's nginx (docs/audit/2026-09-25/api-backend.md section 8), so
    // without it `request.ip` is the PROXY's address on every request, not
    // the caller's, and every per-IP limit (register, password-reset
    // request, the login source throttle) collapses into one shared
    // bucket for the whole site. `true` trusts the immediate hop, which is
    // exactly nginx on the same host/network — never a public-facing
    // multi-hop chain this app would need to pick apart.
    // 13.3.e: trust X-Forwarded-For only from a loopback hop (nginx, or the web
    // server forwarding its viewer's address). `true` took the leftmost entry a
    // client wrote itself, so any caller could choose its own IP.
    new FastifyAdapter({ trustProxy: [...TRUSTED_PROXIES] }),
    {
      // The idempotency fingerprint hashes the bytes the client actually
      // sent, not a re-serialisation of the parsed object — see
      // @yourtal/idempotency/fingerprint for why canonical JSON was avoided.
      rawBody: true,
    },
  );
  app.useGlobalPipes(new ZodValidationPipe());
  // On the raw Fastify instance, before listen: Nest's global guards, pipes and
  // interceptors never run on /api/paysim/*, which speaks Stripe's own API.
  if (await mountPaySim(app.getHttpAdapter().getInstance(), config)) app.enableShutdownHooks();
  // Group 3.9: the OpenID Connect provider, the same way, at /oidc.
  if (await mountOidc(app.getHttpAdapter().getInstance(), app.get<OidcRuntime>(OIDC_RUNTIME))) {
    app.enableShutdownHooks();
  }
  // Spambank's mail API (spambank/BUILD.md §5.3): the JMAP proxy and its helpers, the same way.
  await mountSpambankMail(
    app.getHttpAdapter().getInstance(),
    app.get<ProxyContext>(SPAMBANK_PROXY_CONTEXT),
  );
  // The auto-reply's RFC 8058 one-click opt-out (BUILD.md §4.6): form bodies, outside Nest's JSON pipeline.
  await mountSpambankOptout(
    app.getHttpAdapter().getInstance(),
    app.get<OptoutContext>(SPAMBANK_OPTOUT_CONTEXT),
  );
  // Pay-to-reach, the sender's side (theme 8): signed links, simulated payments, appeals.
  await mountSpambankReach(
    app.getHttpAdapter().getInstance(),
    app.get<ReachContext>(SPAMBANK_REACH_CONTEXT),
  );
  // YORTI, the website assistant (docs/32): off unless every YT_ASSISTANT_* value it needs is set.
  await mountAssistant(app.getHttpAdapter().getInstance(), assistantConfigFrom(process.env));
  await app.listen(config.port, config.host ?? "127.0.0.1");
}

bootstrap().catch((error: unknown) => {
  // A failed boot is unrecoverable (docs/13b section 4); no logger exists
  // this early, so this is the one legitimate direct console use in the app.
  console.error(error);
  process.exitCode = 1;
});
