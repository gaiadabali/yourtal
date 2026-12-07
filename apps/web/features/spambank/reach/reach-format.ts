import type { ReachCurrency, ReachPriceRule } from "@yourtal/contracts/spambank/reach";

/** AUD has cents, IDR has none: the minor-unit exponent per currency. */
const EXPONENT: Record<ReachCurrency, number> = { AUD: 2, IDR: 0 };

export function currencyExponent(currency: ReachCurrency): number {
  return EXPONENT[currency];
}

/** Integer minor units as the text a person edits: `250` AUD -> "2.50", `1500` IDR -> "1500". */
export function minorToInput(minor: number, currency: ReachCurrency): string {
  const exponent = EXPONENT[currency];
  if (exponent === 0) return String(minor);
  const whole = Math.floor(minor / 10 ** exponent);
  const fraction = String(minor % 10 ** exponent).padStart(exponent, "0");
  return `${String(whole)}.${fraction}`;
}

/**
 * What a person typed, as integer minor units; `null` when it is not an amount. No floats: the digits
 * are split and recombined as integers. AUD takes up to two decimals ("." or ","); IDR takes whole
 * rupiah only, and "." or "," are grouping marks there ("1.500" is 1500).
 */
export function parsePriceInput(text: string, currency: ReachCurrency): number | null {
  const cleaned = text.replace(/\s+/g, "").replace(/^(rp|aud|\$)/i, "");
  if (cleaned === "") return null;
  if (EXPONENT[currency] === 0) {
    const digits = cleaned.replace(/[.,]/g, "");
    return /^\d{1,12}$/.test(digits) ? Number(digits) : null;
  }
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(cleaned);
  if (!match) return null;
  const fraction = (match[2] ?? "").padEnd(2, "0");
  return Number(match[1]) * 100 + Number(fraction);
}

export type PriceProblem = "invalid" | "below" | "above";

/** Whether a typed price may be sent: the same bounds the server enforces, checked first for a kind word. */
export function checkPriceInput(
  text: string,
  rule: Pick<ReachPriceRule, "currency" | "minMinor" | "maxMinor">,
): { ok: true; amountMinor: number } | { ok: false; problem: PriceProblem } {
  const amountMinor = parsePriceInput(text, rule.currency);
  if (amountMinor === null) return { ok: false, problem: "invalid" };
  if (amountMinor < rule.minMinor) return { ok: false, problem: "below" };
  if (amountMinor > rule.maxMinor) return { ok: false, problem: "above" };
  return { ok: true, amountMinor };
}

/**
 * A vote count as the screen words it. The API sends `null` below the privacy floor, and the exact
 * number is then never shown: only "fewer than {floor}".
 */
export type VotesDisplay =
  | { readonly kind: "count"; readonly count: number }
  | { readonly kind: "floored"; readonly floor: number };

export function votesDisplay(votes: number | null, floor: number): VotesDisplay {
  return votes === null || votes < floor
    ? { kind: "floored", floor }
    : { kind: "count", count: votes };
}

/** A fresh one-click payment key: 32 url-safe characters, made once per press so a retry pays once. */
export function newIdempotencyKey(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
