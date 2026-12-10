import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";

/**
 * A campaign's cash pool over its life (docs/16 AA2): the business pays the
 * deposit through the simulated payment rail, members are paid from it, and
 * what is left goes back to the business when the campaign ends. Every
 * movement is one reconciliation row; the rows always add up to the pool:
 * deposit = payouts + refund + still held.
 */
export const depositStateSchema = z.enum(["unpaid", "paid"]);
export type DepositState = z.infer<typeof depositStateSchema>;

export const cashPoolEventKindSchema = z.enum([
  "deposit",
  "payout",
  "refund",
  // WP2 (AA4): the uplift line, kept apart from the cash it sits beside.
  "uplift_deposit",
  "uplift",
  "uplift_refund",
]);
export type CashPoolEventKind = z.infer<typeof cashPoolEventKindSchema>;

export const cashPoolEventSchema = z.object({
  kind: cashPoolEventKindSchema,
  amountMinor: minorUnitsSchema,
  /** The simulated rail's reference for a deposit or refund; null for a payout. */
  railRef: z.string().nullable(),
  at: z.iso.datetime(),
});
export type CashPoolEvent = z.infer<typeof cashPoolEventSchema>;

/**
 * The uplift line of a pool (WP2, AA4, OD-6): what the business set aside to fund "up to $2" at
 * partner outlets. Its own reconciliation: deposit = spent + refunded + held. `enabled` is false
 * while PARTNER_OUTLETS is off; the screen then shows no uplift at all.
 */
export const upliftLedgerSchema = z.object({
  enabled: z.boolean(),
  depositMinor: minorUnitsSchema,
  spentMinor: minorUnitsSchema,
  refundedMinor: minorUnitsSchema,
  heldMinor: minorUnitsSchema,
});
export type UpliftLedger = z.infer<typeof upliftLedgerSchema>;

/** `POST .../basket/deposit` body: an optional uplift line, once (needs PARTNER_OUTLETS). */
export const MAX_UPLIFT_DEPOSIT_MINOR = 100_000_000;
export const payDepositSchema = z.object({
  upliftMinor: z.number().int().min(0).max(MAX_UPLIFT_DEPOSIT_MINOR).optional(),
});
export type PayDeposit = z.infer<typeof payDepositSchema>;

export const cashPoolLedgerSchema = z.object({
  campaignId: z.uuid(),
  currency: currencySchema,
  depositState: depositStateSchema,
  depositMinor: minorUnitsSchema,
  paidOutMinor: minorUnitsSchema,
  refundedMinor: minorUnitsSchema,
  heldMinor: minorUnitsSchema,
  uplift: upliftLedgerSchema,
  /** True once the end-of-campaign refund has run. */
  settled: z.boolean(),
  /** The rows add up: deposit = paid out + refunded + held. */
  reconciled: z.boolean(),
  /** Always true: the rail is the simulated one (docs/16 X5). */
  simulated: z.literal(true),
  events: z.array(cashPoolEventSchema),
});
export type CashPoolLedger = z.infer<typeof cashPoolLedgerSchema>;

/** Whether the reconciliation rows agree with the pool's counters, cash and uplift lines both. */
export function poolReconciles(
  pool: {
    depositMinor: number;
    paidMinor: number;
    refundedMinor: number;
    depositPaid: boolean;
    upliftDepositMinor?: number;
    upliftSpentMinor?: number;
    upliftRefundedMinor?: number;
  },
  events: readonly { kind: CashPoolEventKind; amountMinor: number }[],
): boolean {
  const sum = (kind: CashPoolEventKind): number =>
    events.filter((e) => e.kind === kind).reduce((total, e) => total + e.amountMinor, 0);
  const deposited = sum("deposit");
  const upliftDeposited = sum("uplift_deposit");
  const upliftSpent = pool.upliftSpentMinor ?? 0;
  const upliftRefunded = pool.upliftRefundedMinor ?? 0;
  return (
    deposited === (pool.depositPaid ? pool.depositMinor : 0) &&
    sum("payout") === pool.paidMinor &&
    sum("refund") === pool.refundedMinor &&
    pool.paidMinor + pool.refundedMinor <= deposited &&
    upliftDeposited === (pool.upliftDepositMinor ?? 0) &&
    sum("uplift") === upliftSpent &&
    sum("uplift_refund") === upliftRefunded &&
    upliftSpent + upliftRefunded <= upliftDeposited
  );
}
