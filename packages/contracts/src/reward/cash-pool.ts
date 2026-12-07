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

export const cashPoolEventKindSchema = z.enum(["deposit", "payout", "refund"]);
export type CashPoolEventKind = z.infer<typeof cashPoolEventKindSchema>;

export const cashPoolEventSchema = z.object({
  kind: cashPoolEventKindSchema,
  amountMinor: minorUnitsSchema,
  /** The simulated rail's reference for a deposit or refund; null for a payout. */
  railRef: z.string().nullable(),
  at: z.iso.datetime(),
});
export type CashPoolEvent = z.infer<typeof cashPoolEventSchema>;

export const cashPoolLedgerSchema = z.object({
  campaignId: z.uuid(),
  currency: currencySchema,
  depositState: depositStateSchema,
  depositMinor: minorUnitsSchema,
  paidOutMinor: minorUnitsSchema,
  refundedMinor: minorUnitsSchema,
  heldMinor: minorUnitsSchema,
  /** True once the end-of-campaign refund has run. */
  settled: z.boolean(),
  /** The rows add up: deposit = paid out + refunded + held. */
  reconciled: z.boolean(),
  /** Always true: the rail is the simulated one (docs/16 X5). */
  simulated: z.literal(true),
  events: z.array(cashPoolEventSchema),
});
export type CashPoolLedger = z.infer<typeof cashPoolLedgerSchema>;

/** Whether the reconciliation rows agree with the pool's counters. */
export function poolReconciles(
  pool: { depositMinor: number; paidMinor: number; refundedMinor: number; depositPaid: boolean },
  events: readonly { kind: CashPoolEventKind; amountMinor: number }[],
): boolean {
  const sum = (kind: CashPoolEventKind): number =>
    events.filter((e) => e.kind === kind).reduce((total, e) => total + e.amountMinor, 0);
  const deposited = sum("deposit");
  return (
    deposited === (pool.depositPaid ? pool.depositMinor : 0) &&
    sum("payout") === pool.paidMinor &&
    sum("refund") === pool.refundedMinor &&
    pool.paidMinor + pool.refundedMinor <= deposited
  );
}
