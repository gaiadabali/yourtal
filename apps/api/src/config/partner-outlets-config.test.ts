import { describe, expect, it } from "vitest";
import { loadAppConfig } from "./app-config";

const base = {
  DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
  CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
  WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
  SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
  HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
  TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
};

// WP2: partner outlets (AA4 uplift, Studio outlets, settlements) and swaps ship off.
describe("PARTNER_OUTLETS and TRADE_SWAP", () => {
  it("are off unless set, and can be switched on, in production too", () => {
    const off = loadAppConfig(base);
    expect(off.partnerOutlets).toEqual({ enabled: false });
    expect(off.tradeSwap).toEqual({ enabled: false });
    const on = loadAppConfig({
      ...base,
      APP_ENV: "production",
      PARTNER_OUTLETS: "true",
      TRADE_SWAP: "true",
    });
    expect(on.partnerOutlets).toEqual({ enabled: true });
    expect(on.tradeSwap).toEqual({ enabled: true });
  });

  it("refuse a typo rather than reading it as on", () => {
    expect(() => loadAppConfig({ ...base, PARTNER_OUTLETS: "yes" })).toThrow();
    expect(() => loadAppConfig({ ...base, TRADE_SWAP: "on" })).toThrow();
  });
});
