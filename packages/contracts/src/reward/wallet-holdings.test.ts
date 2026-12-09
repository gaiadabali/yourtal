import { describe, expect, it } from "vitest";
import {
  cashBalanceOf,
  groupHoldings,
  walletHoldingsSchema,
  type WalletHolding,
} from "./wallet-holdings";

function holding(overrides: Partial<WalletHolding>): WalletHolding {
  return {
    holdingId: "00000000-0000-4000-8000-000000000001",
    kind: "freebie",
    title: "Free coffee",
    businessId: "biz-1",
    quantity: 1,
    state: "ready",
    earnedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: null,
    campaignId: null,
    ...overrides,
  };
}

describe("groupHoldings", () => {
  it("puts each kind in its own group, newest first", () => {
    const grouped = groupHoldings([
      holding({ kind: "prize", title: "Weekend away" }),
      holding({ kind: "competition_entry", title: "Draw", quantity: 3 }),
      holding({ kind: "instant_gift", title: "Tote bag" }),
      holding({ title: "Older", earnedAt: "2026-11-01T00:00:00.000Z" }),
      holding({ title: "Newer", earnedAt: "2026-12-02T00:00:00.000Z" }),
    ]);
    expect(grouped.prizes.map((h) => h.title)).toEqual(["Weekend away"]);
    expect(grouped.entries[0]?.quantity).toBe(3);
    expect(grouped.gifts).toHaveLength(1);
    expect(grouped.freebies.map((h) => h.title)).toEqual(["Newer", "Older"]);
  });

  it("sums business points per business and programme, ready rows only", () => {
    const grouped = groupHoldings([
      holding({
        kind: "business_points",
        title: "Bean Club",
        quantity: 50,
        businessName: "Bean Co",
      }),
      holding({ kind: "business_points", title: "Bean Club", quantity: 25 }),
      holding({ kind: "business_points", title: "Bean Club", quantity: 999, state: "used" }),
      holding({ kind: "business_points", title: "Other club", quantity: 10, businessId: "biz-2" }),
    ]);
    expect(grouped.businessPoints).toHaveLength(2);
    expect(grouped.businessPoints.find((b) => b.programme === "Bean Club")?.points).toBe(75);
  });
});

describe("cashBalanceOf", () => {
  const now = Date.parse("2026-12-05T00:00:00.000Z");

  it("splits available from held back", () => {
    expect(
      cashBalanceOf(
        [
          { amountMinor: 200, availableAt: "2026-12-01T00:00:00.000Z" },
          { amountMinor: 300, availableAt: "2026-12-07T00:00:00.000Z" },
        ],
        now,
      ),
    ).toEqual({ availableMinor: 200, pendingMinor: 300 });
  });

  it("takes a reversal off the held-back part first and never shows a negative balance", () => {
    expect(
      cashBalanceOf(
        [
          { amountMinor: 300, availableAt: "2026-12-07T00:00:00.000Z" },
          { amountMinor: -300, availableAt: "2026-12-04T00:00:00.000Z" },
        ],
        now,
      ),
    ).toEqual({ availableMinor: 0, pendingMinor: 0 });
    expect(
      cashBalanceOf([{ amountMinor: -50, availableAt: "2026-12-01T00:00:00.000Z" }], now),
    ).toEqual({
      availableMinor: 0,
      pendingMinor: 0,
    });
  });
});

describe("walletHoldingsSchema", () => {
  it("allows cash to be absent and requires it to be marked simulated when present", () => {
    const base = {
      region: "AU",
      points: { availablePoints: 0, pendingPoints: 0 },
      cash: null,
      vouchers: { items: [], hasMore: false },
      businessPoints: [],
      freebies: [],
      prizes: [],
      entries: [],
      gifts: [],
    };
    expect(walletHoldingsSchema.safeParse(base).success).toBe(true);
    const cash = { simulated: true, currency: "AUD", availableMinor: 100, pendingMinor: 0 };
    expect(walletHoldingsSchema.safeParse({ ...base, cash }).success).toBe(true);
    expect(
      walletHoldingsSchema.safeParse({ ...base, cash: { ...cash, simulated: false } }).success,
    ).toBe(false);
  });
});

describe("groupHoldings with loyalty accounts (WP3-T7)", () => {
  const account = {
    businessId: "biz-1",
    programme: "Bean Club",
    pointsLabel: "beans",
    memberRef: "YT-ABCDEFGH23",
  };

  it("adds the label, member number and demo marker to the scheme that has an account", () => {
    const grouped = groupHoldings(
      [
        holding({ kind: "business_points", title: "Bean Club", quantity: 50 }),
        holding({ kind: "business_points", title: "Bean Club", quantity: 70 }),
        holding({
          kind: "business_points",
          title: "Other club",
          quantity: 10,
          businessId: "biz-2",
        }),
      ],
      [account],
    );
    const bean = grouped.businessPoints.find((b) => b.programme === "Bean Club");
    // The sum per business and scheme is unchanged.
    expect(bean).toMatchObject({
      points: 120,
      pointsLabel: "beans",
      memberRef: "YT-ABCDEFGH23",
      simulated: true,
    });
    const other = grouped.businessPoints.find((b) => b.programme === "Other club");
    expect(other).not.toHaveProperty("memberRef");
    expect(other).not.toHaveProperty("simulated");
  });

  it("does not mix a scheme's account into another scheme of the same business", () => {
    const grouped = groupHoldings(
      [holding({ kind: "business_points", title: "Bean Club VIP", quantity: 5 })],
      [account],
    );
    expect(grouped.businessPoints[0]).not.toHaveProperty("memberRef");
  });

  it("is the old shape without accounts", () => {
    const grouped = groupHoldings([holding({ kind: "business_points", quantity: 5 })]);
    expect(grouped.businessPoints[0]).toEqual({
      businessId: "biz-1",
      programme: "Free coffee",
      points: 5,
    });
  });
});
