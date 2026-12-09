import { z } from "zod";
import { resolveDriverMode } from "@yourtal/drivers/driver-mode";

/**
 * YORTI, the website assistant (docs/32). Every value is a plain optional string, parsed leniently here: a
 * blank or bad value turns YORTI off and never stops the API booting. The assistant is a feature of this API,
 * not a reason for it to refuse to start.
 *
 * YourTal's own names only (`YT_ASSISTANT_*`): nothing here, or anywhere in the module, reads another app's
 * assistant settings or OpenRouter key. `YT_ASSISTANT_DRIVER` is not in this shape: `@yourtal/drivers` reads
 * it at boot, under the platform rule (an unknown value, or `live` without the key, refuses the boot).
 */
export const assistantEnvShape = {
  /** Secret. YourTal's own OpenRouter key; the credit cap is set at OpenRouter. */
  YT_ASSISTANT_OPENROUTER_API_KEY: z.string().optional(),
  /** Secret. nginx sends it as `X-Yorti-Proxy`; without a match every route is a 404. */
  YT_ASSISTANT_PROXY_SECRET: z.string().optional(),
  /** Secret. Salts the daily IP and session hashes in the answer log. */
  YT_ASSISTANT_LOG_SALT: z.string().optional(),
  YT_ASSISTANT_MODEL: z.string().optional(),
  YT_ASSISTANT_FALLBACK_MODEL: z.string().optional(),
  YT_ASSISTANT_DAILY_LIMIT: z.string().optional(),
  YT_ASSISTANT_MAX_CONCURRENT: z.string().optional(),
  YT_ASSISTANT_ORIGINS: z.string().optional(),
};

/** Same family as the other GOD assistant's default at launch, but YourTal's own constant (D4). */
export const DEFAULT_ASSISTANT_MODEL = "z-ai/glm-5.3-flash";
export const DEFAULT_DAILY_LIMIT = 1000;
export const DEFAULT_MAX_CONCURRENT = 6;
export const DEFAULT_ORIGINS: readonly string[] = ["https://yourtal.gaiada.com"];
const PROXY_SECRET_MIN = 32;
const LOG_SALT_MIN = 16;
const MODEL_ID = /^[a-z0-9][a-z0-9._-]{0,60}\/[a-z0-9][a-z0-9._:-]{0,100}$/i;

export interface AssistantConfig {
  /** True only with the driver live, the key, the proxy secret and the log salt all usable. */
  readonly enabled: boolean;
  /** Why it is off, as variable names only (never a value): logged once at boot. */
  readonly off: readonly string[];
  readonly apiKey: string;
  readonly proxySecret: string;
  readonly logSalt: string;
  readonly model: string;
  /** Tried once before the first token when `model` fails. Empty: the retry uses `model`. */
  readonly fallbackModel: string;
  readonly dailyLimit: number;
  readonly maxConcurrent: number;
  /** Browser origins allowed to call it (exact `https://host` strings). */
  readonly origins: readonly string[];
}

export type AssistantEnv = Readonly<Record<string, string | undefined>>;

function text(value: string | undefined): string {
  return (value ?? "").trim();
}

function boundedInt(value: string | undefined, fallback: number, max: number): number {
  const raw = text(value);
  if (!/^\d{1,7}$/.test(raw)) return fallback;
  const n = Number.parseInt(raw, 10);
  return n >= 1 && n <= max ? n : fallback;
}

function model(value: string | undefined, fallback: string): string {
  const raw = text(value);
  return MODEL_ID.test(raw) ? raw : fallback;
}

function origins(value: string | undefined): readonly string[] {
  const raw = text(value);
  if (raw === "") return DEFAULT_ORIGINS;
  const out: string[] = [];
  for (const item of raw.split(",")) {
    const candidate = item.trim();
    try {
      const url = new URL(candidate);
      if (url.protocol === "https:" && url.origin === candidate) out.push(candidate);
    } catch {
      // A bad entry is dropped; it never widens the list.
    }
  }
  return out.length > 0 ? out : DEFAULT_ORIGINS;
}

export function assistantConfigFrom(env: AssistantEnv): AssistantConfig {
  const off: string[] = [];
  const mode = resolveDriverMode("yorti_assistant", env);
  if (mode.isErr() || mode.value !== "live") off.push("YT_ASSISTANT_DRIVER");
  const apiKey = text(env["YT_ASSISTANT_OPENROUTER_API_KEY"]);
  if (apiKey === "" || /\s/.test(apiKey)) off.push("YT_ASSISTANT_OPENROUTER_API_KEY");
  const proxySecret = text(env["YT_ASSISTANT_PROXY_SECRET"]);
  const secretOk = proxySecret.length >= PROXY_SECRET_MIN;
  if (!secretOk) off.push("YT_ASSISTANT_PROXY_SECRET");
  const logSalt = text(env["YT_ASSISTANT_LOG_SALT"]);
  if (logSalt.length < LOG_SALT_MIN) off.push("YT_ASSISTANT_LOG_SALT");
  return {
    enabled: off.length === 0,
    off,
    apiKey: off.includes("YT_ASSISTANT_OPENROUTER_API_KEY") ? "" : apiKey,
    // A short secret counts as no secret: every route stays dead rather than guarded by a guessable value.
    proxySecret: secretOk ? proxySecret : "",
    logSalt,
    model: model(env["YT_ASSISTANT_MODEL"], DEFAULT_ASSISTANT_MODEL),
    fallbackModel: model(env["YT_ASSISTANT_FALLBACK_MODEL"], ""),
    dailyLimit: boundedInt(env["YT_ASSISTANT_DAILY_LIMIT"], DEFAULT_DAILY_LIMIT, 100_000),
    maxConcurrent: boundedInt(env["YT_ASSISTANT_MAX_CONCURRENT"], DEFAULT_MAX_CONCURRENT, 50),
    origins: origins(env["YT_ASSISTANT_ORIGINS"]),
  };
}
