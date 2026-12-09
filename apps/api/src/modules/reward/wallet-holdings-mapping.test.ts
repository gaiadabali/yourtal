import { describe, expect, it } from "vitest";
import type { StoredHolding } from "./persistence/holdings.repository";
import { toWalletHoldings, type HoldingsSources } from "./wallet-holdings-mapping";

const NOW = Date.parse("2026-12-05T00:00:00.000Z");

function holding(overrides: Partial<StoredHolding>): StoredHolding {
  return {
    id: "00000000-0000-4000-8000-000000000101",
    kind: "freebie",
    campaignId: null,
    businessId: "biz-1",
    title: "Free coffee",
    quantity: 1,
    state: "ready",
    earnedAt: new Date("2026-12-01T00:00:00.000Z"),
    expiresAt: null,
    ...overrides,
  };
}

const BASE: HoldingsSources = {
  region: "AU",
  points: { availablePoints: 120, pendingPoints: 30 },
  vouchers: [],
  vouchersHasMore: false,
  holdings: [],
  cashEntries: null,
  businessNames: new Map(),
  nowMs: NOW,
};

describe("toWalletHoldings", () => {
  it("leaves cash out entirely when the simulation is off", () => {
    const wallet = toWalletHoldings(BASE);
    expect(wallet.cash).toBeNull();
    expect(wallet.points).toEqual({ availablePoints: 120, pendingPoints: 30 });
    expect(wallet.freebies).toEqual([]);
  });

  it("sums simulated cash in the region's currency, split by holdback", () => {
    const wallet = toWalletHoldings({
      ...BASE,
      cashEntries: [
        { currency: "AUD", amountMinor: 500, availableAt: new Date("2026-12-01T00:00:00.000Z") },
        { currency: "AUD", amountMinor: 200, availableAt: new Date("2026-12-07T00:00:00.000Z") },
        // Cannot exist (the table refuses it), and is never added to an AUD sum.
        {
          currency: "IDR",
          amountMinor: 99_000,
          availableAt: new Date("2026-12-01T00:00:00.000Z"),
        },
      ],
    });
    expect(wallet.cash).toEqual({
      simulated: true,
      topUpEnabled: false,
      currency: "AUD",
      availableMinor: 500,
      pendingMinor: 200,
    });
  });

  it("groups every kind and names the business when it is known", () => {
    const wallet = toWalletHoldings({
      ...BASE,
      businessNames: new Map([["biz-1", "Bean Co"]]),
      holdings: [
        holding({}),
        holding({
          id: "00000000-0000-4000-8000-000000000102",
          kind: "prize",
          title: "Weekend away",
        }),
        holding({
          id: "00000000-0000-4000-8000-000000000103",
          kind: "competition_entry",
          quantity: 2,
        }),
        holding({
          id: "00000000-0000-4000-8000-000000000104",
          kind: "instant_gift",
          businessId: "biz-2",
        }),
        holding({
          id: "00000000-0000-4000-8000-000000000105",
          kind: "business_points",
          title: "Bean Club",
          quantity: 40,
        }),
      ],
    });
    expect(wallet.freebies[0]).toMatchObject({
      businessName: "Bean Co",
      earnedAt: "2026-12-01T00:00:00.000Z",
    });
    expect(wallet.prizes).toHaveLength(1);
    expect(wallet.entries[0]?.quantity).toBe(2);
    expect(wallet.gifts[0]).not.toHaveProperty("businessName");
    expect(wallet.businessPoints).toEqual([
      { businessId: "biz-1", businessName: "Bean Co", programme: "Bean Club", points: 40 },
    ]);
  });
});

describe("toWalletHoldings business points with a loyalty account (WP3-T7)", () => {
  it("carries the scheme's label, our member number and the demo marker", () => {
    const wallet = toWalletHoldings({
      ...BASE,
      holdings: [
        holding({ kind: "business_points", title: "Bean Club", quantity: 70 }),
        holding({
          id: "00000000-0000-4000-8000-000000000102",
          kind: "business_points",
          title: "Bean Club",
          quantity: 50,
        }),
      ],
      loyaltyAccounts: [
        {
          businessId: "biz-1",
          programme: "Bean Club",
          pointsLabel: "beans",
          memberRef: "YT-ABCDEFGH23",
        },
      ],
    });
    expect(wallet.businessPoints).toEqual([
      {
        businessId: "biz-1",
        programme: "Bean Club",
        points: 120,
        pointsLabel: "beans",
        memberRef: "YT-ABCDEFGH23",
        simulated: true,
      },
    ]);
  });

  it("leaves a scheme without an account exactly as before", () => {
    const wallet = toWalletHoldings({
      ...BASE,
      holdings: [holding({ kind: "business_points", title: "Bean Club", quantity: 70 })],
    });
    expect(wallet.businessPoints).toEqual([
      { businessId: "biz-1", programme: "Bean Club", points: 70 },
    ]);
  });
});
