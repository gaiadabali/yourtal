import { describe, expect, it } from "vitest";
import { loadAppConfig } from "./app-config";

// docs/16 X5: reward cash is a simulation, off by default and never in production.
describe("REWARD_CASH_SIM_ENABLED", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is off unless set", () => {
    expect(loadAppConfig(base).rewardCashSim).toEqual({ enabled: false });
    expect(loadAppConfig({ ...base, APP_ENV: "production" }).rewardCashSim).toEqual({
      enabled: false,
    });
  });

  it("can be switched on outside production", () => {
    expect(
      loadAppConfig({ ...base, APP_ENV: "staging", REWARD_CASH_SIM_ENABLED: "true" }).rewardCashSim,
    ).toEqual({ enabled: true });
  });

  it("refuses to boot when switched on in production", () => {
    expect(() =>
      loadAppConfig({ ...base, APP_ENV: "production", REWARD_CASH_SIM_ENABLED: "true" }),
    ).toThrow(/REWARD_CASH_SIM_ENABLED/);
  });

  it("refuses a typo rather than reading it as on", () => {
    expect(() => loadAppConfig({ ...base, REWARD_CASH_SIM_ENABLED: "yes" })).toThrow();
  });
});

// WP1-T4 (OD-3): member top-up creates demo cash out of nothing, so it is off by default.
describe("REWARD_CASH_TOPUP_ENABLED", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is off unless set, and can be switched on", () => {
    expect(loadAppConfig(base).rewardCash).toEqual({ topUpEnabled: false });
    expect(loadAppConfig({ ...base, REWARD_CASH_TOPUP_ENABLED: "true" }).rewardCash).toEqual({
      topUpEnabled: true,
    });
  });

  it("refuses a typo rather than reading it as on", () => {
    expect(() => loadAppConfig({ ...base, REWARD_CASH_TOPUP_ENABLED: "on" })).toThrow();
  });
});
