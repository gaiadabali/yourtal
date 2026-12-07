import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createCompetitionSchema, setCompetitionPermitSchema } from "./competition";
import { commitmentOf, entriesDigestOf, seedMatchesCommitment, winnerIndexOf } from "./draw";

const SEED = "0f".repeat(32);
const ID = "4b5c2f0e-8f1a-4c1e-9d6b-2a0c3e7f9a11";

describe("the competition draw", () => {
  it("is reproducible from the published seed, id and entry list", () => {
    const digest = entriesDigestOf(["a", "b", "c", "d"]);
    const first = winnerIndexOf(SEED, ID, digest, 4);
    expect(first).toBe(winnerIndexOf(SEED, ID, digest, 4));
    expect(first).toBeGreaterThanOrEqual(0);
    expect(first).toBeLessThan(4);
  });

  it("changes when the entry list changes, so entries cannot be slipped in after the seed", () => {
    const outcomes = new Set<number | null>();
    for (let n = 0; n < 40; n += 1) {
      const ids = Array.from({ length: 50 }, (_, i) => `e${String(i)}`);
      ids[n] = "late";
      outcomes.add(winnerIndexOf(SEED, ID, entriesDigestOf(ids), ids.length));
    }
    expect(outcomes.size).toBeGreaterThan(5);
  });

  it("has no winner without entries", () => {
    expect(winnerIndexOf(SEED, ID, entriesDigestOf([]), 0)).toBeNull();
  });

  it("spreads winners roughly evenly across entries", () => {
    const counts = [0, 0, 0, 0];
    for (let run = 0; run < 2000; run += 1) {
      const seed = randomBytes(32).toString("hex");
      counts[winnerIndexOf(seed, ID, "x".padEnd(64, "0"), 4) ?? 0]! += 1;
    }
    for (const count of counts) expect(count).toBeGreaterThan(400);
  });

  it("checks the seed against the commitment shown before entries opened", () => {
    const seed = randomBytes(32).toString("hex");
    const commitment = commitmentOf(seed);
    expect(seedMatchesCommitment(seed, commitment)).toBe(true);
    expect(seedMatchesCommitment(SEED, commitment)).toBe(false);
  });
});

describe("competition contracts", () => {
  const valid = {
    title: "Win a weekend away",
    prizeTitle: "Two nights for two",
    terms: "One entry per member. Adults only. Drawn at random after close.",
    opensAt: "2026-12-08T00:00:00.000Z",
    closesAt: "2026-12-22T00:00:00.000Z",
    jurisdiction: "NSW",
  };

  it("accepts a competition and fills the defaults", () => {
    const parsed = createCompetitionSchema.parse(valid);
    expect(parsed.prizeValidDays).toBe(30);
    expect(parsed.prizeDescription).toBe("");
  });

  it("refuses a close before the open and a run over a year", () => {
    expect(createCompetitionSchema.safeParse({ ...valid, closesAt: valid.opensAt }).success).toBe(
      false,
    );
    expect(
      createCompetitionSchema.safeParse({ ...valid, closesAt: "2028-01-01T00:00:00.000Z" }).success,
    ).toBe(false);
  });

  it("needs a permit number to grant a permit, not to revoke one", () => {
    const base = { businessId: ID, jurisdiction: "NSW" };
    expect(setCompetitionPermitSchema.safeParse({ ...base, status: "granted" }).success).toBe(
      false,
    );
    expect(setCompetitionPermitSchema.safeParse({ ...base, status: "revoked" }).success).toBe(true);
  });
});
