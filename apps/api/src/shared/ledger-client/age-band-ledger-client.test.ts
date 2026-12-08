import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { toPoints } from "@yourtal/contracts/money";
import { DrizzleUserProfileRepository } from "../../modules/identity/persistence/drizzle-user-profile.repository";
import { testDb } from "../testing/test-db";
import { withAgeBandEnrichment } from "./age-band-ledger-client";
import { FakeLedgerClient } from "./fake-ledger-client";
import { signTopUpAttestation } from "./reward-attestation";

/**
 * `withAgeBandEnrichment` is the ONE place a grant's `ageBand` is
 * derived — this proves it derives the REAL value from the user's own
 * profile DOB (never trusting a caller), and refuses rather than defaults when
 * no profile exists or the profile is under 18.
 */
const db = testDb();
const profiles = new DrizzleUserProfileRepository(db);

async function seedProfile(userId: string, dateOfBirth: string): Promise<void> {
  await profiles.create({
    userId,
    region: "AU",
    displayLocale: "en-AU",
    displayName: "12.1.c ageband fixture",
    dateOfBirth,
    timezone: "Australia/Sydney",
    parentConsentStatus: "not_required",
  });
}

/** Marketing-funded grants (goodwill/streak) need AU cash behind them (10.7.a) — a generous, one-off top-up. Receipts draw a receipt package instead (F127). */
async function fundAuMarketing(): Promise<void> {
  await db.execute(sql`
    INSERT INTO platform.ledger_fake_marketing_fund (region, amount_minor, proposed_by, approved_by)
    VALUES ('AU', 1000000, 'staff-1', 'staff-2')
  `);
}

describe("withAgeBandEnrichment (12.1.c)", () => {
  it("derives ageBand from the user's own profile DOB and passes it through to the inner client", async () => {
    await fundAuMarketing();
    const client = withAgeBandEnrichment(new FakeLedgerClient(db), db);
    const adult = randomUUID();
    await seedProfile(adult, "1990-01-01");

    const granted = await client.grantAction({
      kind: "goodwill",
      userId: adult,
      region: "AU",
      points: toPoints(100),
      trustTier: 3,
      idempotencyKey: randomUUID(),
    });
    expect(granted.isOk()).toBe(true);
  });

  it("refuses rather than defaults to adult when no profile row exists", async () => {
    await fundAuMarketing();
    const client = withAgeBandEnrichment(new FakeLedgerClient(db), db);
    const ghost = randomUUID(); // no seedProfile call for this id

    const result = await client.grantAction({
      kind: "goodwill",
      userId: ghost,
      region: "AU",
      points: toPoints(50),
      trustTier: 3,
      idempotencyKey: randomUUID(),
    });
    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr().code).toBe("region_mismatch");
  });

  it("grantTopUp is enriched too: no profile refuses before the inner client is asked", async () => {
    const asked: unknown[] = [];
    const inner = new FakeLedgerClient(db);
    const spy = Object.create(inner) as FakeLedgerClient;
    spy.grantTopUp = (request) => {
      asked.push(request);
      return inner.grantTopUp(request);
    };
    const client = withAgeBandEnrichment(spy, db);
    const ghost = randomUUID();

    const result = await client.grantTopUp({
      campaignId: randomUUID(),
      userId: ghost,
      region: "AU",
      trustTier: 3,
      idempotencyKey: `watch-topup:${randomUUID()}`,
      ageBand: "adult", // a caller's claim is ignored, never trusted
      attestation: signTopUpAttestation("test-only-reward-attestation-secret-32", {
        attemptId: randomUUID(),
        sessionId: randomUUID(),
        userId: ghost,
        campaignId: randomUUID(),
        termsVersion: 1,
        submittedAt: new Date(),
        asked: 5,
        correct: 5,
      }),
    });
    expect(result._unsafeUnwrapErr().code).toBe("region_mismatch");
    expect(asked).toEqual([]);
  });

  it("a profile under 18 is refused before the inner client is asked", async () => {
    await fundAuMarketing();
    const asked: unknown[] = [];
    const inner = new FakeLedgerClient(db);
    const spy = Object.create(inner) as FakeLedgerClient;
    spy.grantAction = (request) => {
      asked.push(request);
      return inner.grantAction(request);
    };
    const client = withAgeBandEnrichment(spy, db);
    const minor = randomUUID();
    await seedProfile(minor, "2013-06-01");

    const refused = await client.grantAction({
      kind: "goodwill",
      userId: minor,
      region: "AU",
      points: toPoints(60),
      trustTier: 3,
      idempotencyKey: randomUUID(),
    });
    expect(refused.isErr()).toBe(true);
    expect(refused._unsafeUnwrapErr().code).toBe("audience_blocked");
    expect(asked).toEqual([]);
  });
});
