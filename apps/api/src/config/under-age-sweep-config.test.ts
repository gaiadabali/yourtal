import { describe, expect, it } from "vitest";
import { loadAppConfig } from "./app-config";

// docs/16 AC2: the under-age sweep erases nothing unless an operator turns it on.
describe("UNDER_AGE_SWEEP", () => {
  const base = {
    DATABASE_URL: "postgres://yourtal_app:app_local_only@127.0.0.1:26432/yourtal",
    CHECKPOINT_TOKEN_SECRET: "test-only-checkpoint-signing-key-not-a-real-secret",
    WEBHOOK_SECRET_ENCRYPTION_KEY: "test-only-webhook-secret-encryption-key-not-a-real-secret",
    SNAP_APP_PARTNER_SECRET: "test-only-snap-app-partner-secret-not-a-real-secret",
    HLS_SIGNING_SECRET: "test-only-hls-signing-secret-not-a-real-one",
    TOTP_SECRET_ENCRYPTION_KEY: "test-only-totp-secret-encryption-key-not-a-real-one",
  };

  it("is off unless set, in every environment", () => {
    for (const APP_ENV of ["dev", "staging", "production"] as const) {
      expect(loadAppConfig({ ...base, APP_ENV }).underAgeSweep).toEqual({ enabled: false });
    }
  });

  it("is on only for the exact value on", () => {
    expect(loadAppConfig({ ...base, UNDER_AGE_SWEEP: "on" }).underAgeSweep).toEqual({
      enabled: true,
    });
    expect(loadAppConfig({ ...base, UNDER_AGE_SWEEP: "off" }).underAgeSweep).toEqual({
      enabled: false,
    });
    expect(() => loadAppConfig({ ...base, UNDER_AGE_SWEEP: "yes" })).toThrow();
  });
});
