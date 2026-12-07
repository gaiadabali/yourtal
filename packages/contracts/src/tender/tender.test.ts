import { describe, expect, it } from "vitest";
import { rankLibraryMatches } from "../library/library-search";
import { postTenderSchema, TENDER_DEFAULT_OPEN_DAYS } from "./tender";

describe("postTenderSchema", () => {
  const base = {
    title: "Running shoes",
    category: "sport_outdoors",
    budgetMinMinor: 8000,
    budgetMaxMinor: 15000,
  };

  it("stays open 3 days unless told otherwise (owner, 2026-12-07)", () => {
    expect(TENDER_DEFAULT_OPEN_DAYS).toBe(3);
    expect(postTenderSchema.parse(base).closesInDays).toBe(3);
  });

  it("refuses a budget whose top is below its bottom, and more than 14 days open", () => {
    expect(postTenderSchema.safeParse({ ...base, budgetMaxMinor: 10 }).success).toBe(false);
    expect(postTenderSchema.safeParse({ ...base, closesInDays: 15 }).success).toBe(false);
  });
});

describe("rankLibraryMatches", () => {
  const m = (
    relevance: number,
    inYourArea: boolean,
    pricePoints: number,
    faceValueMinor = 1000,
  ) => ({
    relevance,
    inYourArea,
    pricePoints,
    faceValueMinor,
  });

  it("puts relevance first, then the member's area, then the cheaper points price", () => {
    const ranked = rankLibraryMatches([
      m(0.4, true, 10),
      m(0.9, false, 900),
      m(0.9, true, 500),
      m(0.92, true, 100),
    ]);
    expect(ranked.map((r) => [r.relevance, r.inYourArea, r.pricePoints])).toEqual([
      [0.92, true, 100],
      [0.9, true, 500],
      [0.9, false, 900],
      [0.4, true, 10],
    ]);
  });
});
