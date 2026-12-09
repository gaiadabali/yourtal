import Fastify from "fastify";
import { describe, expect, it } from "vitest";
import { assertDriversConfiguredForBoot } from "@yourtal/drivers/driver-mode";
import {
  DEFAULT_ASSISTANT_MODEL,
  DEFAULT_DAILY_LIMIT,
  DEFAULT_MAX_CONCURRENT,
  DEFAULT_ORIGINS,
  assistantConfigFrom,
} from "../../config/assistant-config";
import { envSchema } from "../../config/env.schema";
import { mountAssistant } from "./mount";

/**
 * Plan A1: blank, garbage or missing YT_ASSISTANT_* values never stop the API booting; YORTI is simply off.
 * The one exception is the platform's driver rule: `YT_ASSISTANT_DRIVER=live` without its key, or an unknown
 * driver value, refuses the boot like every other boundary (packages/drivers, tested in driver-mode.test.ts).
 */

const GARBAGE = {
  YT_ASSISTANT_OPENROUTER_API_KEY: "  has spaces  ",
  YT_ASSISTANT_PROXY_SECRET: "short",
  YT_ASSISTANT_LOG_SALT: "x",
  YT_ASSISTANT_MODEL: "not a model id!",
  YT_ASSISTANT_FALLBACK_MODEL: "../../etc",
  YT_ASSISTANT_DAILY_LIMIT: "-5",
  YT_ASSISTANT_MAX_CONCURRENT: "lots",
  YT_ASSISTANT_ORIGINS: "http://yourtal.gaiada.com, javascript:alert(1), https://x.example/path",
};

const GOOD = {
  YT_ASSISTANT_DRIVER: "live",
  YT_ASSISTANT_OPENROUTER_API_KEY: "test-only-key",
  YT_ASSISTANT_PROXY_SECRET: "test-only-proxy-secret-0123456789abcdef",
  YT_ASSISTANT_LOG_SALT: "test-only-log-salt",
};

const without = (env: Record<string, string>, name: string): Record<string, string> =>
  Object.fromEntries(Object.entries(env).filter(([k]) => k !== name));

describe("YORTI's config at boot", () => {
  it("is off with nothing set, naming what is missing and no value", () => {
    const config = assistantConfigFrom({});
    expect(config.enabled).toBe(false);
    expect(config.off).toEqual([
      "YT_ASSISTANT_DRIVER",
      "YT_ASSISTANT_OPENROUTER_API_KEY",
      "YT_ASSISTANT_PROXY_SECRET",
      "YT_ASSISTANT_LOG_SALT",
    ]);
  });

  it("is off, with safe defaults, for blank and garbage values", () => {
    for (const env of [
      GARBAGE,
      Object.fromEntries(Object.keys(GARBAGE).map((k) => [k, ""])),
      { ...GARBAGE, YT_ASSISTANT_DRIVER: "simulated" },
    ]) {
      const config = assistantConfigFrom(env);
      expect(config.enabled).toBe(false);
      expect(config.apiKey).toBe("");
      expect(config.proxySecret).toBe("");
      expect(config.model).toBe(DEFAULT_ASSISTANT_MODEL);
      expect(config.fallbackModel).toBe("");
      expect(config.dailyLimit).toBe(DEFAULT_DAILY_LIMIT);
      expect(config.maxConcurrent).toBe(DEFAULT_MAX_CONCURRENT);
      expect(config.origins).toEqual(DEFAULT_ORIGINS);
      expect(JSON.stringify(config.off)).not.toContain("has spaces");
    }
  });

  it("is on only with the driver live and the key, secret and salt usable", () => {
    expect(assistantConfigFrom(GOOD).enabled).toBe(true);
    for (const name of Object.keys(GOOD)) {
      const partial = without(GOOD, name);
      const config = assistantConfigFrom(partial);
      expect(config.enabled, name).toBe(false);
      // Without the key the driver check fails too (platform rule): both are named.
      expect(config.off).toContain(name);
      expect(config.off.every((n) => n === name || n === "YT_ASSISTANT_DRIVER")).toBe(true);
    }
  });

  it("does not take another app's OpenRouter key", () => {
    const rest = without(GOOD, "YT_ASSISTANT_OPENROUTER_API_KEY");
    const config = assistantConfigFrom({ ...rest, OPENROUTER_API_KEY: "someone-elses" });
    expect(config.enabled).toBe(false);
    expect(config.off).toContain("YT_ASSISTANT_OPENROUTER_API_KEY");
  });

  it("parses through the API's env schema, whatever the values", () => {
    const base = {
      DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
      CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
      WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    };
    // The partner app's secret is required too; found by suffix so this module never spells that app's name.
    const partners = Object.keys(envSchema.shape).filter((k) => k.endsWith("_PARTNER_SECRET"));
    const env = {
      ...base,
      ...Object.fromEntries(partners.map((k) => [k, "test-only-partner-secret-not-a-real-one"])),
    };
    expect(envSchema.safeParse({ ...env, ...GARBAGE }).success).toBe(true);
  });

  it("passes the platform driver check with no YT_ASSISTANT_* set", () => {
    expect(assertDriversConfiguredForBoot({}, "development").yorti_assistant).toBe("simulated");
  });

  it("mounts off and answers status ok:false", async () => {
    const app = Fastify();
    await mountAssistant(app, assistantConfigFrom(GARBAGE), { write: () => undefined });
    const res = await app.inject({ method: "GET", url: "/api/assistant/yorti/status" });
    expect(res.json()).toEqual({ ok: false });
    await app.close();
  });
});
