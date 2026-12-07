import { describe, expect, it } from "vitest";
import { poolReconciles } from "./cash-pool";
import { upliftMinor } from "./partner-outlet";
import { daysLeft, nextClaimStep } from "./prize-vault";
import { createTradeOfferSchema } from "./trade";
import { cashRequestRefusal } from "./wallet-cash";
import { walletActivitySchema } from "./wallet-activity";

describe("cash requests", () => {
  it("holds a cash-out to the minimum and the balance", () => {
    expect(cashRequestRefusal("cash_out", "AUD", 999, 5_000)).toBe("below_minimum");
    expect(cashRequestRefusal("cash_out", "AUD", 6_000, 5_000)).toBe("insufficient_cash");
    expect(cashRequestRefusal("cash_out", "AUD", 1_000, 5_000)).toBeNull();
    expect(cashRequestRefusal("cash_out", "IDR", 99_999, 1_000_000)).toBe("below_minimum");
  });

  it("holds a top-up between its minimum and maximum, whatever the balance", () => {
    expect(cashRequestRefusal("top_up", "AUD", 499, 0)).toBe("below_minimum");
    expect(cashRequestRefusal("top_up", "AUD", 50_001, 0)).toBe("above_maximum");
    expect(cashRequestRefusal("top_up", "AUD", 2_000, 0)).toBeNull();
  });
});

describe("partner outlet uplift", () => {
  it("makes $1 worth up to $2, never more, and stops at the business's budget", () => {
    expect(upliftMinor(500, 10_000, 1_000_000)).toBe(500);
    expect(upliftMinor(500, 20_000, 1_000_000)).toBe(500);
    expect(upliftMinor(333, 5_000, 1_000_000)).toBe(166);
    expect(upliftMinor(500, 10_000, 120)).toBe(120);
    expect(upliftMinor(500, 10_000, 0)).toBe(0);
  });
});

describe("prize vault", () => {
  it("moves a claim forward one step at a time", () => {
    expect(nextClaimStep("to_claim", "confirm_details")).toBe("with_business");
    expect(nextClaimStep("with_business", "mark_received")).toBe("received");
    expect(nextClaimStep("to_claim", "mark_received")).toBeNull();
    expect(nextClaimStep("received", "confirm_details")).toBeNull();
  });

  it("counts whole days left, never below zero", () => {
    const now = Date.parse("2026-12-07T00:00:00Z");
    expect(daysLeft(new Date("2026-12-09T12:00:00Z"), now)).toBe(3);
    expect(daysLeft(new Date("2026-12-01T00:00:00Z"), now)).toBe(0);
    expect(daysLeft(null, now)).toBeNull();
  });
});

describe("cash pool reconciliation", () => {
  it("agrees only when the rows add up to the counters", () => {
    const pool = { depositMinor: 1_000, paidMinor: 300, refundedMinor: 700, depositPaid: true };
    const rows = [
      { kind: "deposit" as const, amountMinor: 1_000 },
      { kind: "payout" as const, amountMinor: 300 },
      { kind: "refund" as const, amountMinor: 700 },
    ];
    expect(poolReconciles(pool, rows)).toBe(true);
    expect(poolReconciles({ ...pool, paidMinor: 400 }, rows)).toBe(false);
    expect(poolReconciles({ ...pool, depositPaid: false }, rows)).toBe(false);
  });
});

describe("trade offers", () => {
  it("names the other member by avatar only", () => {
    const parsed = createTradeOfferSchema.safeParse({
      itemKind: "prize",
      itemId: "8f9c2b61-3f0e-4a59-9c38-3b8f1a0e5d21",
      recipientAvatarName: "Brave Quokka",
      priceMinor: null,
      recipientEmail: "someone@example.com",
    });
    expect(parsed.success).toBe(true);
    expect(parsed.success && "recipientEmail" in parsed.data).toBe(false);
  });
});

describe("wallet activity", () => {
  it("parses cash and item lines", () => {
    expect(
      walletActivitySchema.parse({
        items: [
          {
            type: "cash",
            kind: "cash_out",
            currency: "AUD",
            amountMinor: -1_000,
            at: "2026-12-07T00:00:00.000Z",
          },
          {
            type: "item",
            itemKind: "prize",
            event: "received",
            title: "Hamper",
            quantity: 1,
            counterpartAvatar: "Brave Quokka",
            at: "2026-12-07T00:00:00.000Z",
          },
        ],
      }).items,
    ).toHaveLength(2);
  });
});
