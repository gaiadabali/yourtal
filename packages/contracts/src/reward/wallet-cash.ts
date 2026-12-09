import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import type { Currency } from "../money/currency";

/**
 * Cash top-up and cash-out (docs/16 AA3). Both run through the simulated
 * cash rail only (`REWARD_CASH_SIM_ENABLED`, refused in production): a
 * request is `pending`, then `paid` once the rail settles it. No money moves.
 */
export const CASH_REQUEST_DIRECTIONS = ["top_up", "cash_out"] as const;
export const cashRequestDirectionSchema = z.enum(CASH_REQUEST_DIRECTIONS);
export type CashRequestDirection = z.infer<typeof cashRequestDirectionSchema>;

export const cashRequestStateSchema = z.enum(["pending", "paid", "refused"]);
export type CashRequestState = z.infer<typeof cashRequestStateSchema>;

/** Per currency, in minor units: AUD cents, whole Rupiah. */
export const CASH_LIMITS: Readonly<
  Record<
    Currency,
    { readonly minCashOut: number; readonly minTopUp: number; readonly maxTopUp: number }
  >
> = {
  AUD: { minCashOut: 1_000, minTopUp: 500, maxTopUp: 50_000 },
  IDR: { minCashOut: 100_000, minTopUp: 50_000, maxTopUp: 5_000_000 },
};

export const createCashRequestSchema = z.object({
  direction: cashRequestDirectionSchema,
  amountMinor: minorUnitsSchema.refine((n) => n > 0, "The amount is above zero."),
});
export type CreateCashRequest = z.infer<typeof createCashRequestSchema>;

export const cashRequestViewSchema = z.object({
  requestId: z.uuid(),
  direction: cashRequestDirectionSchema,
  currency: currencySchema,
  amountMinor: minorUnitsSchema,
  state: cashRequestStateSchema,
  /** The identity check a cash-out passed; a top-up needs none. */
  identityCheck: z.enum(["passed", "not_needed"]),
  createdAt: z.iso.datetime(),
  settledAt: z.iso.datetime().nullable(),
});
export type CashRequestView = z.infer<typeof cashRequestViewSchema>;

/** One line of the cash history, newest first. Amounts are signed. */
export const CASH_ENTRY_KINDS = [
  "earn",
  "reverse",
  "top_up",
  "cash_out",
  "cash_out_return",
  "outlet_spend",
  "trade_in",
  "trade_out",
] as const;
export const cashEntryKindSchema = z.enum(CASH_ENTRY_KINDS);
export type CashEntryKind = z.infer<typeof cashEntryKindSchema>;

/** Kinds that add to the balance; the rest take from it. */
export const CASH_CREDIT_KINDS: ReadonlySet<CashEntryKind> = new Set([
  "earn",
  "top_up",
  "cash_out_return",
  "trade_in",
]);

export const cashHistoryEntrySchema = z.object({
  kind: cashEntryKindSchema,
  amountMinor: z.number().int(),
  createdAt: z.iso.datetime(),
  /** The campaign title for an earning, the outlet for a spend; absent otherwise. */
  label: z.string().optional(),
});
export type CashHistoryEntry = z.infer<typeof cashHistoryEntrySchema>;

export const walletCashDetailSchema = z.object({
  currency: currencySchema,
  availableMinor: minorUnitsSchema,
  pendingMinor: minorUnitsSchema,
  minCashOutMinor: minorUnitsSchema,
  minTopUpMinor: minorUnitsSchema,
  maxTopUpMinor: minorUnitsSchema,
  requests: z.array(cashRequestViewSchema),
  history: z.array(cashHistoryEntrySchema),
  /** Always true today: wallet cash is demo cash (docs/16 AA3); members see a Demo badge. */
  simulated: z.boolean(),
  /** OD-3: top-up is off unless REWARD_CASH_TOPUP_ENABLED; the panel then offers cash-out only. */
  topUpEnabled: z.boolean(),
});
export type WalletCashDetail = z.infer<typeof walletCashDetailSchema>;

export type CashRequestRefusal =
  "below_minimum" | "above_maximum" | "insufficient_cash" | "identity_check_required";

/** Checks a request against the limits and the available balance; null when it may go ahead. */
export function cashRequestRefusal(
  direction: CashRequestDirection,
  currency: Currency,
  amountMinor: number,
  availableMinor: number,
): CashRequestRefusal | null {
  const limits = CASH_LIMITS[currency];
  if (direction === "top_up") {
    if (amountMinor < limits.minTopUp) return "below_minimum";
    if (amountMinor > limits.maxTopUp) return "above_maximum";
    return null;
  }
  if (amountMinor < limits.minCashOut) return "below_minimum";
  if (amountMinor > availableMinor) return "insufficient_cash";
  return null;
}
