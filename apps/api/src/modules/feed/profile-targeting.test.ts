import { describe, expect, it } from "vitest";
import { profileTargetMatches } from "./ranking";

const viewer = {
  occupations: new Set(["professionals"]),
  spendCategories: new Set(["groceries", "travel"]),
};
const targets = (occupations: string[], spendCategories: string[], channel = "online") => ({
  occupations,
  spendCategories,
  channel,
});

describe("profileTargetMatches (owner 2026-12-07)", () => {
  it("lets an untargeted online campaign reach everyone, profiled or not", () => {
    expect(profileTargetMatches(undefined, null)).toBe(true);
    expect(profileTargetMatches(targets([], []), null)).toBe(true);
  });

  it("never offers an off-line campaign in the feed: its code opens it", () => {
    expect(profileTargetMatches(targets([], [], "print_code"), viewer)).toBe(false);
  });

  it("needs one matching code in every list the campaign sets", () => {
    expect(profileTargetMatches(targets(["professionals"], []), viewer)).toBe(true);
    expect(profileTargetMatches(targets(["sales"], []), viewer)).toBe(false);
    expect(profileTargetMatches(targets(["professionals"], ["travel", "pets"]), viewer)).toBe(true);
    expect(profileTargetMatches(targets(["professionals"], ["pets"]), viewer)).toBe(false);
  });

  it("keeps hand-picked campaigns from anyone without a profile, teens included", () => {
    expect(profileTargetMatches(targets(["professionals"], []), null)).toBe(false);
  });
});
