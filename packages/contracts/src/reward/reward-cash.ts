import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import type { Region } from "../region/region";
import { basketCurrencyFor, cashViewersLeft } from "./reward-basket";

/**
 * The most cash one viewer can earn from a campaign's basket (AUD in AU, IDR in ID),
 * read from the cash line's amount per viewer. Whole minor units and a currency, never
 * points converted to money: the backing rate does not reach a client (docs/16 X, K6).
 */
export const rewardCashSchema = z.object({
  amountMinor: minorUnitsSchema,
  currency: currencySchema,
});
export type RewardCash = z.infer<typeof rewardCashSchema>;

export interface RewardCashPool {
  readonly currency: string | null;
  readonly depositMinor: number;
  readonly perViewerMinor: number;
  readonly paidMinor: number;
  readonly refundedMinor: number;
  /** The simulated deposit has settled and the pool has not been refunded. */
  readonly funded: boolean;
}

/**
 * What a campaign may promise a viewer in cash: only while the pool is funded and still
 * covers one more viewer, and only in the campaign's own region currency. Otherwise null,
 * and the member app says nothing about cash.
 */
export function rewardCashOf(pool: RewardCashPool, region: Region): RewardCash | null {
  if (!pool.funded || pool.perViewerMinor <= 0) return null;
  if (pool.currency !== basketCurrencyFor(region)) return null;
  if (cashViewersLeft(pool) < 1) return null;
  const parsed = rewardCashSchema.safeParse({
    amountMinor: pool.perViewerMinor,
    currency: pool.currency,
  });
  return parsed.success ? parsed.data : null;
}
