import { describe, expect, it } from "vitest";
import { rewardCashOf, rewardCashSchema, type RewardCashPool } from "./reward-cash";

const pool: RewardCashPool = {
  currency: "AUD",
  depositMinor: 10_000,
  perViewerMinor: 250,
  paidMinor: 0,
  refundedMinor: 0,
  funded: true,
};

describe("rewardCashOf", () => {
  it("names the amount per viewer in the region's currency", () => {
    expect(rewardCashOf(pool, "AU")).toEqual({ amountMinor: 250, currency: "AUD" });
    const rupiah = { ...pool, currency: "IDR", perViewerMinor: 5_000, depositMinor: 500_000 };
    expect(rewardCashOf(rupiah, "ID")).toEqual({ amountMinor: 5_000, currency: "IDR" });
  });

  it("says nothing about cash until the deposit is paid", () => {
    expect(rewardCashOf({ ...pool, funded: false }, "AU")).toBeNull();
  });

  it("says nothing once the pool cannot pay one more viewer", () => {
    expect(rewardCashOf({ ...pool, paidMinor: 9_900 }, "AU")).toBeNull();
    expect(rewardCashOf({ ...pool, paidMinor: 9_750 }, "AU")).toEqual({
      amountMinor: 250,
      currency: "AUD",
    });
  });

  it("never names a currency that is not the campaign's region", () => {
    expect(rewardCashOf(pool, "ID")).toBeNull();
    expect(rewardCashOf({ ...pool, currency: null }, "AU")).toBeNull();
  });

  it("ignores a line that pays nothing", () => {
    expect(rewardCashOf({ ...pool, perViewerMinor: 0 }, "AU")).toBeNull();
  });
});

describe("rewardCashSchema", () => {
  it("takes whole minor units and a known currency, and nothing else", () => {
    expect(rewardCashSchema.safeParse({ amountMinor: 250, currency: "AUD" }).success).toBe(true);
    expect(rewardCashSchema.safeParse({ amountMinor: 2.5, currency: "AUD" }).success).toBe(false);
    expect(rewardCashSchema.safeParse({ amountMinor: -1, currency: "AUD" }).success).toBe(false);
    expect(rewardCashSchema.safeParse({ amountMinor: 250, currency: "USD" }).success).toBe(false);
  });
});
