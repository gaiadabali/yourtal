import type { Currency } from "@yourtal/contracts/money/currency";
import { formatCashAmount } from "@yourtal/ui/money-amount";

/** A cash amount as the server sends it: whole minor units and a currency. No Zod here, so it costs nothing in a client bundle. */
export interface CashAmount {
  readonly amountMinor: number;
  readonly currency: Currency;
}

/** "AUD $5.00" in en-AU, "Rp25.000" in id-ID: the amount the server holds, never points converted. */
export function formatRewardCash(cash: CashAmount, locale: string): string {
  return formatCashAmount(cash.amountMinor, cash.currency, locale);
}

/**
 * A reward written cash first, points second ("AUD $5.00 + 120 points"). A campaign that
 * pays no cash keeps the points alone, since points are then the whole reward.
 */
export function rewardWithCash(
  cash: CashAmount | null | undefined,
  pointsLabel: string,
  locale: string,
): string {
  return cash ? `${formatRewardCash(cash, locale)} + ${pointsLabel}` : pointsLabel;
}
