import { describe, expect, it } from "vitest";
import { planBasketIssuance, type IssuanceCashPool, type IssuanceLine } from "./basket-issuance";

const pool: IssuanceCashPool = {
  depositMinor: 1_000,
  perViewerMinor: 300,
  paidMinor: 0,
  refundedMinor: 0,
  thresholdCorrect: 3,
};
const entry: IssuanceLine = {
  lineNo: 1,
  kind: "competition_entry",
  unitsPerViewer: 2,
  thresholdCorrect: null,
  maxUnits: null,
  issuedUnits: 0,
};
const coffee: IssuanceLine = {
  lineNo: 2,
  kind: "freebie",
  unitsPerViewer: 1,
  thresholdCorrect: 4,
  maxUnits: 10,
  issuedUnits: 9,
};

describe("planBasketIssuance", () => {
  it("pays the cash share and every line that qualifies", () => {
    const plan = planBasketIssuance({ cash: pool, lines: [entry, coffee], correct: 5 });
    expect(plan.cashMinor).toBe(300);
    expect(plan.cashSkip).toBeNull();
    expect(plan.lines).toEqual([
      { lineNo: 1, kind: "competition_entry", units: 2 },
      { lineNo: 2, kind: "freebie", units: 1 },
    ]);
  });

  it("keeps issuing non-cash rewards after the cash runs out", () => {
    const spent = { ...pool, paidMinor: 900 };
    const plan = planBasketIssuance({ cash: spent, lines: [entry], correct: 5 });
    expect(plan.cashMinor).toBe(0);
    expect(plan.cashSkip).toBe("pool_spent");
    expect(plan.lines).toEqual([{ lineNo: 1, kind: "competition_entry", units: 2 }]);
  });

  it("never pays part of the per-viewer amount", () => {
    const almost = { ...pool, paidMinor: 600, refundedMinor: 101 };
    expect(planBasketIssuance({ cash: almost, lines: [], correct: 5 }).cashMinor).toBe(0);
  });

  it("applies each threshold on its own", () => {
    const plan = planBasketIssuance({ cash: pool, lines: [entry, coffee], correct: 2 });
    expect(plan.cashSkip).toBe("below_threshold");
    expect(plan.lines.map((l) => l.lineNo)).toEqual([1]);
    expect(plan.skipped).toEqual([{ lineNo: 2, reason: "below_threshold" }]);
  });

  it("stops a line at its cap", () => {
    const full = { ...coffee, issuedUnits: 10 };
    expect(planBasketIssuance({ cash: null, lines: [full], correct: 5 }).skipped).toEqual([
      { lineNo: 2, reason: "cap_reached" },
    ]);
  });

  it("says there is no cash when the basket has none", () => {
    expect(planBasketIssuance({ cash: null, lines: [], correct: 5 }).cashSkip).toBe("no_cash");
  });

  it("never pays more than the deposit over any number of viewers", () => {
    let paid = 0;
    for (let viewer = 0; viewer < 20; viewer += 1) {
      const plan = planBasketIssuance({
        cash: { ...pool, paidMinor: paid },
        lines: [],
        correct: 5,
      });
      paid += plan.cashMinor;
    }
    expect(paid).toBe(900);
    expect(paid).toBeLessThanOrEqual(pool.depositMinor);
  });
});
