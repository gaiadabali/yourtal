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
    expect(loadAppConfig(base).rewardCash).toEqual({ topUpEnabled: false, cashOutRail: "book" });
    expect(loadAppConfig({ ...base, REWARD_CASH_TOPUP_ENABLED: "true" }).rewardCash).toEqual({
      topUpEnabled: true,
      cashOutRail: "book",
    });
  });

  it("refuses a typo rather than reading it as on", () => {
    expect(() => loadAppConfig({ ...base, REWARD_CASH_TOPUP_ENABLED: "on" })).toThrow();
  });
});

// WP1-T9 (OD-5): the wallet terms are the legal team's, so they are off until published.
describe("WALLET_TERMS_PUBLISHED", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is unpublished unless set", () => {
    expect(loadAppConfig(base).walletTerms).toEqual({ published: false, version: null });
  });

  it("publishes with a version, in production too", () => {
    const env = { ...base, WALLET_TERMS_PUBLISHED: "true", WALLET_TERMS_VERSION: "2026-12-a" };
    expect(loadAppConfig(env).walletTerms).toEqual({ published: true, version: "2026-12-a" });
    expect(loadAppConfig({ ...env, APP_ENV: "production" }).walletTerms?.published).toBe(true);
  });

  it("refuses to boot published without a version", () => {
    expect(() => loadAppConfig({ ...base, WALLET_TERMS_PUBLISHED: "true" })).toThrow(
      /WALLET_TERMS_VERSION/,
    );
  });

  it("refuses a typo rather than reading it as on", () => {
    expect(() => loadAppConfig({ ...base, WALLET_TERMS_PUBLISHED: "yes" })).toThrow();
  });
});

// WP1-T5/T6 (OD-4): cash-out settles as a book entry unless the payout rail is asked for, never in production.
describe("REWARD_CASH_OUT_RAIL", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is book unless set to payout", () => {
    expect(loadAppConfig(base).rewardCash?.cashOutRail).toBe("book");
    expect(loadAppConfig({ ...base, REWARD_CASH_OUT_RAIL: "payout" }).rewardCash?.cashOutRail).toBe(
      "payout",
    );
  });

  it("refuses payout in production, and a typo anywhere", () => {
    expect(() =>
      loadAppConfig({ ...base, APP_ENV: "production", REWARD_CASH_OUT_RAIL: "payout" }),
    ).toThrow(/REWARD_CASH_OUT_RAIL=payout is refused/);
    expect(() => loadAppConfig({ ...base, REWARD_CASH_OUT_RAIL: "bank" })).toThrow();
  });
});
