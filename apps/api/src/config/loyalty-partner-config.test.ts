import { describe, expect, it } from "vitest";
import { loadAppConfig } from "./app-config";

// WP3-T7 (OD-8): loyalty points on the demo ledger are not a real scheme's points, so the
// simulated driver is never allowed where real people are. Unset means today's record-only.
describe("LOYALTY_PARTNER_DRIVER", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is record_only unless set, in production too", () => {
    expect(loadAppConfig(base).loyaltyPartner).toEqual({ driver: "record_only" });
    expect(loadAppConfig({ ...base, APP_ENV: "production" }).loyaltyPartner).toEqual({
      driver: "record_only",
    });
    expect(
      loadAppConfig({ ...base, APP_ENV: "production", LOYALTY_PARTNER_DRIVER: "record_only" })
        .loyaltyPartner,
    ).toEqual({ driver: "record_only" });
  });

  it("can be simulated outside production", () => {
    for (const appEnv of ["dev", "staging"]) {
      expect(
        loadAppConfig({ ...base, APP_ENV: appEnv, LOYALTY_PARTNER_DRIVER: "simulated" })
          .loyaltyPartner,
      ).toEqual({ driver: "simulated" });
    }
  });

  it("refuses to boot with the simulated driver in production", () => {
    expect(() =>
      loadAppConfig({ ...base, APP_ENV: "production", LOYALTY_PARTNER_DRIVER: "simulated" }),
    ).toThrow(/LOYALTY_PARTNER_DRIVER=simulated is refused/);
  });

  it("refuses a word it does not know rather than reading it as simulated", () => {
    expect(() => loadAppConfig({ ...base, LOYALTY_PARTNER_DRIVER: "live" })).toThrow();
    expect(() => loadAppConfig({ ...base, LOYALTY_PARTNER_DRIVER: "true" })).toThrow();
  });
});
