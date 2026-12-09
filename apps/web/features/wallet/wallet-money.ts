import type { Currency } from "@yourtal/contracts/money/currency";
import { minorUnitExponent } from "@yourtal/contracts/money/minor-unit";
import { formatCashAmount } from "@yourtal/ui/money-amount";

/**
 * Money for the wallet's client leaves. No Zod and no contract schema here, so it
 * costs nothing in a lazy chunk; `wallet-money.test.ts` pins `upliftMinor` to the
 * contract's own rule.
 */

/** Major-unit text ("12.50", "1,250" for Rupiah) to integer minor units; null when it is not an amount. */
export function parseMajorToMinor(input: string, currency: Currency): number | null {
  const exponent = minorUnitExponent(currency);
  const text = input.trim().replace(/\s/g, "");
  if (text === "") return null;
  // Rupiah has no decimals, so "." and "," can only be thousands separators there.
  const cleaned = exponent === 0 ? text.replace(/[.,]/g, "") : text.replace(/,/g, "");
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return null;
  const [, whole = "", fraction = ""] = match;
  if (fraction.length > exponent) return null;
  const minor = Number(whole + fraction.padEnd(exponent, "0"));
  return Number.isSafeInteger(minor) && minor > 0 ? minor : null;
}

/** The base amount an outlet's "worth up to" line is written for: $1 in Australia, Rp10.000 in Indonesia. */
export function outletLabelBase(currency: Currency): number {
  return currency === "IDR" ? 10_000 : 100;
}

const MAX_UPLIFT_BPS = 10_000;

/** The uplift on a spend: the outlet's rate, capped by what its business has left (mirrors `upliftMinor`). */
export function upliftPreviewMinor(
  cashMinor: number,
  upliftBps: number,
  budgetLeftMinor: number,
): number {
  const rate = Math.min(Math.max(0, upliftBps), MAX_UPLIFT_BPS);
  const raw = Math.floor((cashMinor * rate) / MAX_UPLIFT_BPS);
  return Math.max(0, Math.min(raw, budgetLeftMinor));
}

/** "AUD $1" and "AUD $2": what the base amount is worth at the outlet's rate, for "Every AUD $1 is worth up to AUD $2". */
export function outletWorth(
  upliftBps: number,
  currency: Currency,
  locale: string,
): { base: string; worth: string } {
  const base = outletLabelBase(currency);
  const worth = base + upliftPreviewMinor(base, upliftBps, Number.MAX_SAFE_INTEGER);
  // "AUD $1.00" reads as "AUD $1"; Rupiah has no decimals to drop.
  const compact = (n: number) =>
    minorUnitExponent(currency) === 0
      ? formatCashAmount(n, currency, locale)
      : formatCashAmount(n, currency, locale).replace(/[.,]0+$/, "");
  return { base: compact(base), worth: compact(worth) };
}

/** Cash anywhere in the wallet: "AUD $12.50" for AUD, "Rp25.000" for IDR. */
export function formatMinor(amountMinor: number, currency: Currency, locale: string): string {
  return formatCashAmount(amountMinor, currency, locale);
}
