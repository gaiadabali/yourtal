import { describe, expect, it } from "vitest";
import { formatRewardCash, rewardWithCash } from "./campaign-reward-cash";

describe("reward cash copy", () => {
  it("writes AUD as AUD $ and IDR as Rp", () => {
    expect(formatRewardCash({ amountMinor: 500, currency: "AUD" }, "en-AU")).toBe("AUD $5.00");
    expect(formatRewardCash({ amountMinor: 25000, currency: "IDR" }, "id-ID")).toMatch(
      /^Rp\s?25\.000$/,
    );
  });

  it("leads with the cash and puts the points second", () => {
    expect(rewardWithCash({ amountMinor: 500, currency: "AUD" }, "120 points", "en-AU")).toBe(
      "AUD $5.00 + 120 points",
    );
  });

  it("keeps the points alone when the campaign pays no cash", () => {
    expect(rewardWithCash(null, "120 points", "en-AU")).toBe("120 points");
    expect(rewardWithCash(undefined, "120 points", "en-AU")).toBe("120 points");
  });
});
