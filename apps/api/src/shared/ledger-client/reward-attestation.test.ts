import { describe, expect, it } from "vitest";
import { attestationTime, signRewardAttestation, signTopUpAttestation } from "./reward-attestation";

describe("signRewardAttestation (4.4.c)", () => {
  it("signs an uplift as v3-uplift: the vector attest_test.go's TestTheUpliftIsSigned asserts", () => {
    const attestation = signRewardAttestation("test-only-reward-attestation-secret-32", {
      sessionId: "s1",
      userId: "u1",
      campaignId: "c1",
      termsVersion: 2,
      completedAt: new Date("2026-09-26T10:00:00Z"),
      asked: 3,
      correct: 2,
      upliftBps: 2000,
    });
    expect(attestation.upliftBps).toBe(2000);
    expect(attestation.signature).toBe(
      "46cbe618619d4c35b892225154228b8f3b8289c4b6cc61ec8fa941b736af3ddd",
    );
  });

  it("matches the ledger's canonical string: the vector attest_test.go asserts", () => {
    const attestation = signRewardAttestation("test-only-reward-attestation-secret-32", {
      sessionId: "s1",
      userId: "u1",
      campaignId: "c1",
      termsVersion: 2,
      completedAt: new Date("2026-09-26T10:00:00.456Z"),
      asked: 3,
      correct: 2,
    });
    expect(attestation.completedAt).toBe("2026-09-26T10:00:00Z");
    expect(attestation.signature).toBe(
      "6a7e21138773bb39109cdfb82c83d629c9a7bc14c8dfdd652e26bda936b9903a",
    );
  });

  it("drops milliseconds, as Go's RFC3339 does", () => {
    expect(attestationTime(new Date("2026-01-02T03:04:05.999Z"))).toBe("2026-01-02T03:04:05Z");
  });
});

describe("signTopUpAttestation (owner decision 2026-12-04)", () => {
  const secret = "test-only-reward-attestation-secret-32";
  const attempt = {
    attemptId: "a1",
    sessionId: "s1",
    userId: "u1",
    campaignId: "c1",
    termsVersion: 2,
    submittedAt: new Date("2026-12-04T10:00:00Z"),
    asked: 5,
    correct: 4,
  };

  it("matches the ledger's v2-topup canonical string: the vector topup_test.go asserts", () => {
    const attestation = signTopUpAttestation(secret, attempt);
    expect(attestation).toEqual({
      attemptId: "a1",
      sessionId: "s1",
      termsVersion: 2,
      submittedAt: "2026-12-04T10:00:00Z",
      asked: 5,
      correct: 4,
      signature: "30226cefcd1037ccd39b6400584333f42849512d9e14b4ad2b62b73e056f9de0",
    });
  });

  it("never equals a completion signature over the same fields", () => {
    const completion = signRewardAttestation(secret, {
      sessionId: "s1",
      userId: "u1",
      campaignId: "c1",
      termsVersion: 2,
      completedAt: attempt.submittedAt,
      asked: 5,
      correct: 4,
    });
    expect(signTopUpAttestation(secret, attempt).signature).not.toBe(completion.signature);
  });
});
