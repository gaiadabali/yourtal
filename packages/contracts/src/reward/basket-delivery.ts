import type { CampaignScoringRule } from "../campaign/campaign";
import { questionShare } from "../watch/reward-for-completion";
import type { BasketLineKind } from "./reward-instrument";

/**
 * What one member is owed from a basket after a completed view or a better
 * retry (docs/16 AA1). Pure: the API runs it under the basket row's lock,
 * so the counters it reads cannot move underneath it.
 *
 * - Cash follows the points rule: `per_question` pays floor(per viewer × k / N),
 *   any other rule pays the whole amount per viewer. A retry pays only the
 *   difference over what this member already holds from the campaign (W3).
 * - Cash is all or nothing per payment: a pool that cannot cover the whole
 *   difference pays none of it, and the non-cash lines still issue (X3).
 * - Each line issues once per member; a line missed on attempt 1 issues on
 *   the first retry that clears its threshold.
 */
export interface DeliveryCashPool {
  readonly depositMinor: number;
  readonly perViewerMinor: number;
  readonly paidMinor: number;
  readonly refundedMinor: number;
  readonly thresholdCorrect: number | null;
  /** The simulated deposit has settled; nothing pays from an unfunded pool. */
  readonly funded: boolean;
}

export interface DeliveryLine {
  readonly lineNo: number;
  readonly kind: BasketLineKind;
  readonly unitsPerViewer: number;
  readonly thresholdCorrect: number | null;
  readonly maxUnits: number | null;
  readonly issuedUnits: number;
}

export interface DeliveryInput {
  readonly scoringRule: CampaignScoringRule;
  readonly asked: number;
  /** The member's best score so far on this campaign. */
  readonly correct: number;
  readonly cash: DeliveryCashPool | null;
  readonly lines: readonly DeliveryLine[];
  /** Cash this member already holds from this campaign. */
  readonly cashAlreadyPaidMinor: number;
  /** Lines this member already holds from this campaign. */
  readonly linesAlreadyIssued: ReadonlySet<number>;
}

export type DeliveryCashSkip =
  "no_cash" | "deposit_unfunded" | "below_threshold" | "already_paid" | "pool_spent";
export type DeliveryLineSkip = "below_threshold" | "cap_reached" | "already_issued";

export interface DeliveryPlan {
  /** What to pay now (a difference on a retry), never negative. */
  readonly cashMinor: number;
  /** The member's cash total from this campaign once this payment lands. */
  readonly cashTargetMinor: number;
  readonly cashSkip: DeliveryCashSkip | null;
  readonly lines: readonly { lineNo: number; kind: BasketLineKind; units: number }[];
  readonly skipped: readonly { lineNo: number; reason: DeliveryLineSkip }[];
}

const meets = (threshold: number | null, correct: number): boolean =>
  threshold === null || correct >= threshold;

/** The cash share for a score: the points rule, applied to the amount per viewer. */
export function cashShareMinor(
  scoringRule: CampaignScoringRule,
  perViewerMinor: number,
  asked: number,
  correct: number,
): number {
  if (perViewerMinor <= 0) return 0;
  if (scoringRule !== "per_question") return perViewerMinor;
  return questionShare(perViewerMinor, asked, correct);
}

function planCash(input: DeliveryInput): {
  cashMinor: number;
  cashTargetMinor: number;
  cashSkip: DeliveryCashSkip | null;
} {
  const paid = input.cashAlreadyPaidMinor;
  const none = (cashSkip: DeliveryCashSkip) => ({ cashMinor: 0, cashTargetMinor: paid, cashSkip });
  const pool = input.cash;
  if (pool === null || pool.perViewerMinor <= 0) return none("no_cash");
  if (!pool.funded) return none("deposit_unfunded");
  if (!meets(pool.thresholdCorrect, input.correct)) return none("below_threshold");
  const target = cashShareMinor(input.scoringRule, pool.perViewerMinor, input.asked, input.correct);
  const delta = target - paid;
  if (delta <= 0) return none("already_paid");
  if (pool.depositMinor - pool.paidMinor - pool.refundedMinor < delta) return none("pool_spent");
  return { cashMinor: delta, cashTargetMinor: target, cashSkip: null };
}

export function planBasketDelivery(input: DeliveryInput): DeliveryPlan {
  const lines: { lineNo: number; kind: BasketLineKind; units: number }[] = [];
  const skipped: { lineNo: number; reason: DeliveryLineSkip }[] = [];
  for (const line of input.lines) {
    if (input.linesAlreadyIssued.has(line.lineNo)) {
      skipped.push({ lineNo: line.lineNo, reason: "already_issued" });
    } else if (!meets(line.thresholdCorrect, input.correct)) {
      skipped.push({ lineNo: line.lineNo, reason: "below_threshold" });
    } else if (line.maxUnits !== null && line.issuedUnits + line.unitsPerViewer > line.maxUnits) {
      skipped.push({ lineNo: line.lineNo, reason: "cap_reached" });
    } else {
      lines.push({ lineNo: line.lineNo, kind: line.kind, units: line.unitsPerViewer });
    }
  }
  return { ...planCash(input), lines, skipped };
}
