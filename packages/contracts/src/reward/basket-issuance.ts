import type { BasketLineKind } from "./reward-instrument";

/**
 * Who gets what from a basket for one completed view (docs/16 X3). Pure, so
 * the rule is tested once and every caller agrees. Not wired to the watch
 * completion yet: that sits beside the scoring code and gets its own review.
 *
 * - Cash is first come, first served: a viewer is paid the full amount per
 *   viewer while the pool still holds it, and nothing (never a part) after.
 * - Every non-cash line keeps issuing after the cash runs out, until its own cap.
 * - A threshold of null means any completed view qualifies.
 */
export interface IssuanceCashPool {
  readonly depositMinor: number;
  readonly perViewerMinor: number;
  readonly paidMinor: number;
  readonly refundedMinor: number;
  readonly thresholdCorrect: number | null;
}

export interface IssuanceLine {
  readonly lineNo: number;
  readonly kind: BasketLineKind;
  readonly unitsPerViewer: number;
  readonly thresholdCorrect: number | null;
  readonly maxUnits: number | null;
  readonly issuedUnits: number;
}

export interface IssuanceInput {
  readonly cash: IssuanceCashPool | null;
  readonly lines: readonly IssuanceLine[];
  /** The viewer's correct answers on the attempt being paid. */
  readonly correct: number;
}

export type CashSkip = "no_cash" | "below_threshold" | "pool_spent";
export type LineSkip = "below_threshold" | "cap_reached";

export interface IssuancePlan {
  readonly cashMinor: number;
  readonly cashSkip: CashSkip | null;
  readonly lines: readonly {
    readonly lineNo: number;
    readonly kind: BasketLineKind;
    readonly units: number;
  }[];
  readonly skipped: readonly { readonly lineNo: number; readonly reason: LineSkip }[];
}

function meets(threshold: number | null, correct: number): boolean {
  return threshold === null || correct >= threshold;
}

export function planBasketIssuance(input: IssuanceInput): IssuancePlan {
  let cashMinor = 0;
  let cashSkip: CashSkip | null = null;
  const pool = input.cash;
  if (pool === null || pool.perViewerMinor <= 0) {
    cashSkip = "no_cash";
  } else if (!meets(pool.thresholdCorrect, input.correct)) {
    cashSkip = "below_threshold";
  } else if (pool.depositMinor - pool.paidMinor - pool.refundedMinor < pool.perViewerMinor) {
    cashSkip = "pool_spent";
  } else {
    cashMinor = pool.perViewerMinor;
  }

  const lines: { lineNo: number; kind: BasketLineKind; units: number }[] = [];
  const skipped: { lineNo: number; reason: LineSkip }[] = [];
  for (const line of input.lines) {
    if (!meets(line.thresholdCorrect, input.correct)) {
      skipped.push({ lineNo: line.lineNo, reason: "below_threshold" });
    } else if (line.maxUnits !== null && line.issuedUnits + line.unitsPerViewer > line.maxUnits) {
      skipped.push({ lineNo: line.lineNo, reason: "cap_reached" });
    } else {
      lines.push({ lineNo: line.lineNo, kind: line.kind, units: line.unitsPerViewer });
    }
  }
  return { cashMinor, cashSkip, lines, skipped };
}
