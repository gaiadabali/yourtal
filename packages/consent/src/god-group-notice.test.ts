import { describe, expect, it } from "vitest";
import { mayUseSignalFor } from "./consent-query";
import {
  GOD_GROUP_NOTICE,
  godConsentRecordSchema,
  isInGod,
  shouldBeAsked,
  toConsentRecord,
} from "./god-group-notice";
import type { GodConsentRecord } from "./god-group-notice";

const USER = "11111111-1111-4111-8111-111111111111";

function decided(over: Partial<GodConsentRecord> = {}): GodConsentRecord {
  return godConsentRecordSchema.parse({
    userId: USER,
    region: "AU",
    noticeId: GOD_GROUP_NOTICE.id,
    noticeVersion: GOD_GROUP_NOTICE.version,
    decision: "accepted",
    method: "registration",
    track: "adult",
    recordedAt: "2026-11-27T00:00:00Z",
    ...over,
  });
}

const NEXT_VERSION = { ...GOD_GROUP_NOTICE, version: "1.2" };

describe("the notice", () => {
  it("is the shared contract the three apps record against", () => {
    expect(GOD_GROUP_NOTICE).toStrictEqual({
      id: "god-group-notice",
      version: "1.1",
      effectiveFrom: "2026-11-27",
      url: "https://god.gaiada.com/privacy-notice/",
    });
  });
});

describe("asking the person", () => {
  it("asks someone who has never decided", () => {
    expect(shouldBeAsked(null)).toBe(true);
  });

  it.each(["accepted", "declined", "withdrawn"] as const)(
    "does not ask again after %s at the current version",
    (decision) => {
      const method = decision === "withdrawn" ? "request" : "next_sign_in";
      expect(shouldBeAsked(decided({ decision, method }))).toBe(false);
    },
  );

  it.each(["accepted", "declined", "withdrawn"] as const)(
    "asks again after %s once the version changes",
    (decision) => {
      const method = decision === "withdrawn" ? "request" : "next_sign_in";
      expect(shouldBeAsked(decided({ decision, method }), NEXT_VERSION)).toBe(true);
    },
  );

  it("asks when the decision on file is a legacy one on the retired teen track", () => {
    expect(shouldBeAsked(decided({ method: "guardian", track: "teen" }))).toBe(true);
  });
});

describe("who is in GOD", () => {
  it("only an acceptance of the current version counts", () => {
    expect(isInGod(decided())).toBe(true);
    expect(isInGod(decided(), NEXT_VERSION)).toBe(false);
    expect(isInGod(decided({ decision: "declined", method: "next_sign_in" }))).toBe(false);
    expect(isInGod(decided({ decision: "withdrawn", method: "request" }))).toBe(false);
    expect(isInGod(null)).toBe(false);
  });

  it("an acceptance of v1.0 (before the Indonesia hosting correction) no longer counts", () => {
    const v10 = decided({ noticeVersion: "1.0" });
    expect(isInGod(v10)).toBe(false);
    expect(shouldBeAsked(v10)).toBe(true);
  });

  it("a legacy teen-track row still parses and never counts as in GOD", () => {
    const legacy = decided({ method: "guardian", track: "teen" });
    expect(legacy.track).toBe("teen");
    expect(isInGod(legacy)).toBe(false);
  });
});

describe("god_group_insights through mayUseSignalFor", () => {
  it("allows an adult who accepted the current notice", () => {
    const decision = mayUseSignalFor({
      purpose: "god_group_insights",
      jurisdiction: "AU",
      records: [toConsentRecord(decided())],
      currentPhase: "P1",
    });
    expect(decision).toEqual({
      allowed: true,
      basis: { type: "consent", policyVersionId: "god-group-notice@1.1" },
    });
  });

  it("reads a decline as no", () => {
    const decision = mayUseSignalFor({
      purpose: "god_group_insights",
      jurisdiction: "AU",
      records: [toConsentRecord(decided({ decision: "declined", method: "next_sign_in" }))],
      currentPhase: "P1",
    });
    expect(decision.allowed).toBe(false);
  });

  it("treats an acceptance of an older notice as stale", () => {
    const decision = mayUseSignalFor({
      purpose: "god_group_insights",
      jurisdiction: "AU",
      records: [toConsentRecord(decided({ noticeVersion: "0.9" }))],
      currentPhase: "P1",
    });
    expect(decision).toEqual({
      allowed: false,
      reason: {
        type: "consent_stale",
        consentedVersionId: "god-group-notice@0.9",
        currentVersionId: "god-group-notice@1.1",
      },
    });
  });
});
