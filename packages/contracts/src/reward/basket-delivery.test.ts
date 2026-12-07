import { describe, expect, it } from "vitest";
import {
  cashShareMinor,
  planBasketDelivery,
  type DeliveryCashPool,
  type DeliveryInput,
  type DeliveryLine,
} from "./basket-delivery";

const pool: DeliveryCashPool = {
  depositMinor: 1_000,
  perViewerMinor: 500,
  paidMinor: 0,
  refundedMinor: 0,
  thresholdCorrect: null,
  funded: true,
};
const entry: DeliveryLine = {
  lineNo: 1,
  kind: "competition_entry",
  unitsPerViewer: 1,
  thresholdCorrect: null,
  maxUnits: null,
  issuedUnits: 0,
};
const coffee: DeliveryLine = {
  lineNo: 2,
  kind: "freebie",
  unitsPerViewer: 1,
  thresholdCorrect: 4,
  maxUnits: 2,
  issuedUnits: 0,
};
const base: DeliveryInput = {
  scoringRule: "per_question",
  asked: 5,
  correct: 3,
  cash: pool,
  lines: [entry, coffee],
  cashAlreadyPaidMinor: 0,
  linesAlreadyIssued: new Set(),
};

describe("cashShareMinor", () => {
  it("pays floor(per viewer × k / N) per question, the whole amount otherwise", () => {
    expect(cashShareMinor("per_question", 500, 5, 3)).toBe(300);
    expect(cashShareMinor("per_question", 333, 5, 2)).toBe(133);
    expect(cashShareMinor("per_question", 500, 5, 0)).toBe(0);
    expect(cashShareMinor("base_only", 500, 5, 0)).toBe(500);
  });
});

describe("planBasketDelivery", () => {
  it("pays the cash share and every line that qualifies on the first attempt", () => {
    const plan = planBasketDelivery(base);
    expect(plan).toMatchObject({ cashMinor: 300, cashTargetMinor: 300, cashSkip: null });
    expect(plan.lines.map((l) => l.lineNo)).toEqual([1]);
    expect(plan.skipped).toEqual([{ lineNo: 2, reason: "below_threshold" }]);
  });

  it("tops up only the difference on a better retry, and issues a line it now clears", () => {
    const plan = planBasketDelivery({
      ...base,
      correct: 5,
      cash: { ...pool, paidMinor: 300 },
      cashAlreadyPaidMinor: 300,
      linesAlreadyIssued: new Set([1]),
    });
    expect(plan.cashMinor).toBe(200);
    expect(plan.cashTargetMinor).toBe(500);
    expect(plan.lines.map((l) => l.lineNo)).toEqual([2]);
    expect(plan.skipped).toEqual([{ lineNo: 1, reason: "already_issued" }]);
  });

  it("pays nothing twice for the same score", () => {
    const plan = planBasketDelivery({ ...base, cashAlreadyPaidMinor: 300 });
    expect(plan).toMatchObject({ cashMinor: 0, cashSkip: "already_paid" });
  });

  it("keeps issuing non-cash after the cash pool is spent", () => {
    const plan = planBasketDelivery({
      ...base,
      correct: 5,
      cash: { ...pool, paidMinor: 600 },
    });
    expect(plan).toMatchObject({ cashMinor: 0, cashSkip: "pool_spent" });
    expect(plan.lines.map((l) => l.lineNo)).toEqual([1, 2]);
  });

  it("never pays from an unfunded deposit, and respects line caps", () => {
    const plan = planBasketDelivery({
      ...base,
      correct: 5,
      cash: { ...pool, funded: false },
      lines: [entry, { ...coffee, issuedUnits: 2 }],
    });
    expect(plan.cashSkip).toBe("deposit_unfunded");
    expect(plan.skipped).toEqual([{ lineNo: 2, reason: "cap_reached" }]);
  });

  it("refuses cash below its own threshold", () => {
    const plan = planBasketDelivery({ ...base, cash: { ...pool, thresholdCorrect: 4 } });
    expect(plan.cashSkip).toBe("below_threshold");
  });
});
