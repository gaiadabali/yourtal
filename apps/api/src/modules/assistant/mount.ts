import { createHash, timingSafeEqual } from "node:crypto";
import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { CHAT_BODY_MAX_BYTES, assistantPath } from "@yourtal/contracts/assistant/chat";
import type { AssistantBrand } from "@yourtal/contracts/assistant/chat";
import type { AssistantConfig } from "../../config/assistant-config";
import { yortiProfile } from "./brands/yorti/profile";
import { UNREADABLE_BODY, createHandler } from "./core/handler";
import { createHarness } from "./core/harness";
import { createLlm } from "./core/llm";
import type { FetchLike, Llm } from "./core/llm";
import { createLog } from "./core/log";
import { createLimiter } from "./core/ratelimit";
import { BASE_HEADERS } from "./core/sse";
import type { BrandProfile } from "./core/types";

/**
 * The website assistant's two routes, on the raw Fastify instance beside the Spambank mounts (docs/32 §2.1, A8):
 *
 *   GET  /api/assistant/yorti/status   {"ok":true|false}
 *   POST /api/assistant/yorti/chat     text/event-stream
 *
 * Fail closed, in this order, before any body is read:
 *  1. The proxy gate. nginx adds `X-Yorti-Proxy: <YT_ASSISTANT_PROXY_SECRET>`. With no usable secret set, status
 *     answers `{"ok":false}` and chat is a 404; with a secret set, a missing or wrong header is a 404 on both.
 *  2. The browser checks: a cross-site `Sec-Fetch-Site`, or an `Origin` not in `YT_ASSISTANT_ORIGINS`, is a 403.
 *  3. The body: JSON only, 16 KB at most (413), anything unreadable a 400.
 * Then the handler: chat is a 404 unless the assistant is fully configured (`AssistantConfig.enabled`).
 *
 * Only the brands in the contract's closed list get routes; any other `/api/assistant/*` path is the app's 404.
 * The module holds no member data and never touches the database: it imports no `@yourtal/db` and no `pg`
 * (isolation.test.ts).
 */

const PROFILES: Readonly<Record<AssistantBrand, BrandProfile>> = { yorti: yortiProfile };
const PROXY_HEADER = "x-yorti-proxy";
/** `none` is a visitor typing the URL; anything but these two is another site's page. */
const SAME_SITE_FETCH: ReadonlySet<string> = new Set(["same-origin", "none"]);

export interface MountAssistantOptions {
  /** Replaces the OpenRouter client (tests). Used only when the config is enabled. */
  readonly llm?: Llm;
  /** Passed to the OpenRouter client (tests). */
  readonly fetch?: FetchLike;
  readonly now?: () => number;
  /** Where log lines go; stdout by default. */
  readonly write?: (line: string) => void;
  readonly pingMs?: number;
  readonly chunkDelayMs?: number;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

function send(reply: FastifyReply, status: number, body: unknown): FastifyReply {
  return reply
    .code(status)
    .headers({ ...BASE_HEADERS })
    .send(body);
}

export async function mountAssistant(
  fastify: FastifyInstance,
  config: AssistantConfig,
  options: MountAssistantOptions = {},
): Promise<void> {
  const brand: AssistantBrand = "yorti";
  const profile = PROFILES[brand];
  const now = options.now ?? Date.now;
  const log = createLog({
    brand,
    salt: config.logSalt,
    now,
    ...(options.write === undefined ? {} : { write: options.write }),
  });
  const llm: Llm | null = config.enabled
    ? (options.llm ??
      createLlm({
        apiKey: config.apiKey,
        model: config.model,
        ...(config.fallbackModel === "" ? {} : { fallbackModel: config.fallbackModel }),
        referer: profile.referer,
        title: profile.appTitle,
        ...(options.fetch === undefined ? {} : { fetch: options.fetch }),
      }))
    : null;
  // Names only, never a value.
  if (llm === null) log.info("off", { missing: config.off.join(",") });
  const limiter = createLimiter({
    now,
    dailyLimit: config.dailyLimit,
    maxConcurrent: config.maxConcurrent,
  });
  const handler = createHandler({
    profile,
    harness: createHarness(profile),
    llm,
    limiter,
    log,
    now,
    ...(options.pingMs === undefined ? {} : { pingMs: options.pingMs }),
    ...(options.chunkDelayMs === undefined ? {} : { chunkDelayMs: options.chunkDelayMs }),
  });
  const expected = config.proxySecret === "" ? null : digest(config.proxySecret);
  const origins = new Set(config.origins);
  const statusPath = assistantPath(brand, "status");
  const chatPath = assistantPath(brand, "chat");

  const proxied = (request: FastifyRequest): boolean => {
    const got = request.headers[PROXY_HEADER];
    if (expected === null || typeof got !== "string" || got === "") return false;
    return timingSafeEqual(digest(got), expected);
  };
  const crossSite = (request: FastifyRequest): boolean => {
    const site = request.headers["sec-fetch-site"];
    if (typeof site === "string" && !SAME_SITE_FETCH.has(site.toLowerCase())) return true;
    const origin = request.headers.origin;
    return typeof origin === "string" && !origins.has(origin);
  };

  await fastify.register((scope, _opts, done) => {
    scope.removeAllContentTypeParsers();
    scope.addContentTypeParser(
      "application/json",
      { parseAs: "string", bodyLimit: CHAT_BODY_MAX_BYTES },
      (_request, body, parsed) => {
        try {
          parsed(null, JSON.parse(String(body)) as unknown);
        } catch {
          parsed(null, UNREADABLE_BODY);
        }
      },
    );
    scope.setErrorHandler((error, _request, reply) => {
      if (reply.sent || reply.raw.headersSent) return;
      const status = (error as { statusCode?: unknown }).statusCode;
      if (status === 413) return send(reply, 413, { error: "too_large" });
      if (status === 400 || status === 415) return send(reply, 400, { error: "bad_request" });
      log.error("request failed", { err: error instanceof Error ? error.name : "error" });
      return send(reply, 500, { error: "server_error" });
    });

    // Before the body is read: a request that fails here never reaches the parser.
    // A hook that answers does not call `next`: the request ends there.
    scope.addHook("onRequest", (request, reply, next) => {
      if (expected === null) {
        const isStatus = request.method === "GET" && request.routeOptions.url === statusPath;
        void (isStatus
          ? send(reply, 200, { ok: false })
          : send(reply, 404, { error: "not_found" }));
        return;
      }
      if (!proxied(request)) {
        void send(reply, 404, { error: "not_found" });
        return;
      }
      if (crossSite(request)) {
        void send(reply, 403, { error: "forbidden" });
        return;
      }
      next();
    });
    scope.addHook("onClose", (_instance, next) => {
      limiter.stop();
      next();
    });

    // Routes for the contract's closed brand list only (YORTI is its one member): no `:brand` parameter.
    scope.get(statusPath, (_request, reply) => {
      reply.hijack();
      handler.status(reply.raw);
    });
    scope.post(chatPath, async (request, reply) => {
      reply.hijack();
      await handler.chat({ body: request.body, ip: request.ip }, reply.raw);
    });
    done();
  });
}
