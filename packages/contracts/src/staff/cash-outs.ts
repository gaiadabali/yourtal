import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { cashRequestStateSchema } from "../reward/wallet-cash";

/** `reward.cash_payout.status`: the payout rail's own state. Null on a row means the book rail (no payout row). */
export const CASH_PAYOUT_STATUSES = [
  "transfer_pending",
  "payout_pending",
  "paid",
  "failed",
] as const;
export const cashPayoutStatusSchema = z.enum(CASH_PAYOUT_STATUSES);
export type CashPayoutStatus = z.infer<typeof cashPayoutStatusSchema>;

/** The queue never returns more than this many rows, newest first. */
export const STAFF_CASH_OUT_LIMIT = 100;

/**
 * `GET /api/staff/cash-outs` (WP1-T8): `state` narrows on the cash REQUEST's state
 * (pending, paid, refused), not on the payout status; each row carries both.
 */
export const staffCashOutQuerySchema = z.object({ state: cashRequestStateSchema.optional() });
export type StaffCashOutQuery = z.infer<typeof staffCashOutQuerySchema>;

/** One cash-out request. Strict: nothing beyond these eight fields is ever returned (no region, no bank detail beyond last4). */
export const staffCashOutRowSchema = z
  .object({
    requestId: z.uuid(),
    userId: z.string().min(1),
    currency: currencySchema,
    amountMinor: minorUnitsSchema,
    /** The request's own state. */
    state: cashRequestStateSchema,
    /** From the payout row; null for the book rail, which has none. */
    payoutStatus: cashPayoutStatusSchema.nullable(),
    failureCode: z.string().nullable(),
    /** Last four digits of the member's payout account; null when there is none. */
    accountLast4: z
      .string()
      .regex(/^[0-9]{4}$/)
      .nullable(),
  })
  .strict();
export type StaffCashOutRow = z.infer<typeof staffCashOutRowSchema>;

export const staffCashOutListSchema = z.array(staffCashOutRowSchema);
export type StaffCashOutList = z.infer<typeof staffCashOutListSchema>;
