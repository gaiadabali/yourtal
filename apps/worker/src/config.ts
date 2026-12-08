import { z } from "zod";

/**
 * The one Zod-parsed config object for this app (docs/13b section 7), same
 * convention as `apps/api/src/config/env.schema.ts` — every variable this
 * process reads is declared here, once, so a missing one fails fast at boot.
 *
 * `DATABASE_URL` has no default, same reasoning as the API's: a fallback is
 * the thing a test quietly selects, and a worker silently pointed at the
 * wrong database would run real job side effects against it.
 */
const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.url(),
  // The ledger's loopback address and the shared service-auth secret, with
  // the same dev defaults as apps/api's.
  LEDGER_BASE_URL: z.url().default("http://127.0.0.1:26910"),
  LEDGER_SERVICE_SECRET: z.string().min(32).default("local-only-ledger-service-secret-not-real"),
  // TASKS.md 11.5.h: same switch as apps/api's own `LEDGER_MODE`
  // (env.schema.ts) — one env var, read by both processes. `streak-backstop`
  // is the only job that currently branches on it (it writes a grant
  // itself, unlike the read-only release/expiry jobs above).
  LEDGER_MODE: z.enum(["fake", "live"]).default("fake"),
  // TASKS.md 8.3.e: same loopback pattern as the ledger's above, for
  // services/voucher/internal/serviceauth — the worker drains its webhook
  // outbox from here. Same env var names and defaults apps/api's
  // env.schema.ts already declares (both processes read one shared .env).
  VOUCHER_BASE_URL: z.url().default("http://voucher:8080"),
  VOUCHER_SERVICE_SECRET: z.string().min(32).default("local-only-voucher-service-secret-not-real"),
  // TASKS.md 8.3.c: the same key apps/api seals a webhook's own signing
  // secret under (env.schema.ts) — this job has to recover it to sign each
  // delivery, so both processes read one shared key, never two.
  WEBHOOK_SECRET_ENCRYPTION_KEY: z
    .string()
    .min(32)
    .default("local-only-webhook-secret-encryption-key-not-a-real-secret"),
  // TASKS.md 10.4.c (EW-18): where nginx's own access log lives on this
  // box. Empty by default -- dev and CI have no nginx in front of them, and
  // `delivery-log-ingest.ts` treats "" as "nothing to ingest yet" rather
  // than failing; staging's `.gaiadeploy.yml` sets the real path.
  NGINX_ACCESS_LOG_PATH: z.string().default(""),
  // 13.1: the demo reset and daily demo activity. Both refuse to run unless
  // the owner URL and the demo password are set, and never in production.
  // The API's enum: a typo must not reach receiversFor() as an empty list (3.7 Y4).
  APP_ENV: z.enum(["dev", "staging", "production"]).default("dev"),
  DATABASE_OWNER_URL: z.url().optional(),
  STAGING_DEMO_PASSWORD: z.string().min(1).optional(),
  // 13.2.b (F95): the non-staff demo logins' own password; staff keep the one above.
  STAGING_REVIEW_PASSWORD: z.string().min(1).optional(),
  SITE_URL: z.url().optional(),
  // Helios's api port (infra/PORTS.md); a local slot sets its own.
  DEMO_API_BASE_URL: z.url().default("http://127.0.0.1:26301"),
  // 3.7 Y4: the app-event sender signs with the API's OIDC keys and issuer (same variables
  // and defaults as env.schema.ts). APP_EVENTS_DRIVER=live requires both to be set.
  OIDC_ISSUER: z.url().optional(),
  OIDC_JWKS_PATH: z.string().min(1).default("/opt/yourtal/secrets/oidc/jwks.json"),
});

export interface WorkerConfig {
  readonly nodeEnv: "development" | "test" | "production";
  /** Production forces the identity check before earning (F126). */
  readonly appEnv: "dev" | "staging" | "production";
  readonly databaseUrl: string;
  readonly ledger: {
    readonly baseUrl: string;
    readonly serviceSecret: string;
    readonly mode: "fake" | "live";
  };
  readonly voucher: { readonly baseUrl: string; readonly serviceSecret: string };
  readonly webhookSecretEncryptionKey: string;
  readonly nginxAccessLogPath: string;
  /** The OIDC issuer and signing keys, for the app-event sender. */
  readonly oidc: { readonly issuer: string; readonly jwksPath: string };
  /** Present only where the demo world may be reset (never production). */
  readonly demo?: {
    readonly ownerDatabaseUrl: string;
    readonly password: string;
    readonly reviewPassword?: string;
    readonly siteUrl: string;
    readonly apiBaseUrl: string;
  };
}

/** `process.env` is read in exactly this one file. Everything else takes `WorkerConfig`. */
export function loadWorkerConfig(source: NodeJS.ProcessEnv = process.env): WorkerConfig {
  const env = envSchema.parse(source);
  return {
    nodeEnv: env.NODE_ENV,
    appEnv: env.APP_ENV,
    databaseUrl: env.DATABASE_URL,
    ledger: {
      baseUrl: env.LEDGER_BASE_URL,
      serviceSecret: env.LEDGER_SERVICE_SECRET,
      mode: env.LEDGER_MODE,
    },
    voucher: { baseUrl: env.VOUCHER_BASE_URL, serviceSecret: env.VOUCHER_SERVICE_SECRET },
    webhookSecretEncryptionKey: env.WEBHOOK_SECRET_ENCRYPTION_KEY,
    nginxAccessLogPath: env.NGINX_ACCESS_LOG_PATH,
    oidc: {
      // The API's default for staging and production (F109); dev never sends live.
      issuer: env.OIDC_ISSUER ?? "https://yourtal.gaiada.com/oidc",
      jwksPath: env.OIDC_JWKS_PATH,
    },
    ...(env.APP_ENV !== "production" &&
    env.DATABASE_OWNER_URL !== undefined &&
    env.STAGING_DEMO_PASSWORD !== undefined
      ? {
          demo: {
            ownerDatabaseUrl: env.DATABASE_OWNER_URL,
            password: env.STAGING_DEMO_PASSWORD,
            ...(env.STAGING_REVIEW_PASSWORD === undefined
              ? {}
              : { reviewPassword: env.STAGING_REVIEW_PASSWORD }),
            // Links in the demo world point at the web app; staging's is fixed (.gaiadeploy.yml).
            siteUrl:
              env.SITE_URL ??
              (env.APP_ENV === "staging" ? "https://yourtal.gaiada.com" : "http://127.0.0.1:3000"),
            apiBaseUrl: env.DEMO_API_BASE_URL,
          },
        }
      : {}),
  };
}
