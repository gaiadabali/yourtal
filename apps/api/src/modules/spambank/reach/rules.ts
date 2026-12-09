import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  REACH_SIG_PATTERN,
  SPAMBANK_REACH_PAGE_PREFIX,
  type ReachInvoiceStatus,
} from "@yourtal/contracts/spambank/reach";

/**
 * Pay-to-reach rules with no I/O: price bounds, the invoice and payment state machines, the floored
 * counts members see, invoice references and the signed pay link. The database repeats the state machine
 * as a trigger (20261207180000_spambank_pay_to_reach.sql), so neither half can be skipped.
 */

export interface PriceRule {
  readonly currency: "AUD" | "IDR";
  readonly defaultMinor: number;
  readonly minMinor: number;
  readonly maxMinor: number;
  readonly invoiceTtlHours: number;
  readonly blockThreshold: number;
  readonly privacyFloor: number;
  readonly votesPerDay: number;
}

/** The smallest privacy floor any rule may carry (k >= 10). */
export const PRIVACY_FLOOR_MIN = 10;

export type PriceCheck =
  | { readonly ok: true; readonly amountMinor: number }
  | { readonly ok: false; readonly code: "below_minimum" | "above_maximum" | "not_whole" };

export function checkPrice(rule: PriceRule, amountMinor: number): PriceCheck {
  if (!Number.isSafeInteger(amountMinor)) return { ok: false, code: "not_whole" };
  if (amountMinor < rule.minMinor) return { ok: false, code: "below_minimum" };
  if (amountMinor > rule.maxMinor) return { ok: false, code: "above_maximum" };
  return { ok: true, amountMinor };
}

const INVOICE_MOVES: Readonly<Record<ReachInvoiceStatus, readonly ReachInvoiceStatus[]>> = {
  open: ["paid", "expired", "void"],
  paid: [],
  expired: [],
  void: [],
};

export function canMoveInvoice(from: ReachInvoiceStatus, to: ReachInvoiceStatus): boolean {
  return INVOICE_MOVES[from].includes(to);
}

export type PaymentStatus = "pending" | "succeeded" | "failed";

const PAYMENT_MOVES: Readonly<Record<PaymentStatus, readonly PaymentStatus[]>> = {
  pending: ["succeeded", "failed"],
  succeeded: [],
  failed: [],
};

export function canMovePayment(from: PaymentStatus, to: PaymentStatus): boolean {
  return PAYMENT_MOVES[from].includes(to);
}

/**
 * What an invoice is worth paying: `open` and not past its expiry. An `open` row past its expiry is
 * treated as expired even before the sweep marks it.
 */
export function payable(
  invoice: { readonly status: ReachInvoiceStatus; readonly expiresAt: Date },
  now: Date,
): "payable" | "expired" | "paid" | "void" {
  if (invoice.status === "paid") return "paid";
  if (invoice.status === "void") return "void";
  if (invoice.status === "expired" || invoice.expiresAt.getTime() <= now.getTime())
    return "expired";
  return "payable";
}

/** A count shown to a member: exact at or above the floor, otherwise null ("fewer than k"). */
export function flooredCount(count: number, floor: number): number | null {
  const k = Math.max(floor, PRIVACY_FLOOR_MIN);
  return count >= k ? count : null;
}

/** Whether `votes` distinct members reach the rule's threshold (never below the privacy floor). */
export function reachesThreshold(
  votes: number,
  rule: Pick<PriceRule, "blockThreshold" | "privacyFloor">,
): boolean {
  return votes >= Math.max(rule.blockThreshold, rule.privacyFloor, PRIVACY_FLOOR_MIN);
}

const REF_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** `SB-` and 10 characters without look-alikes (no I, O, 0, 1). */
export function newInvoiceRef(random: (n: number) => Buffer = randomBytes): string {
  const bytes = random(10);
  let out = "";
  // 32 symbols: the low 5 bits of each byte pick one uniformly (no modulo bias).
  for (const byte of bytes) out += REF_ALPHABET[byte & 0x1f] ?? "A";
  return `SB-${out}`;
}

const SIG_LENGTH = 22;

/**
 * The sender's pay link signs its registrable domain, like the opt-out link, with a different purpose
 * prefix so one link can never stand in for the other. Only a domain that got a notice can open its page.
 */
export function reachSig(key: string, domain: string): string {
  return createHmac("sha256", key)
    .update(`reach-pay:v1:${domain}`)
    .digest("base64url")
    .slice(0, SIG_LENGTH);
}

export function verifyReachSig(key: string, domain: string, sig: string): boolean {
  if (!REACH_SIG_PATTERN.test(sig)) return false;
  const expected = Buffer.from(reachSig(key, domain));
  const given = Buffer.from(sig);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export function reachPayPage(origin: string, key: string, domain: string): string {
  return `${origin}${SPAMBANK_REACH_PAGE_PREFIX}/${encodeURIComponent(domain)}/${reachSig(key, domain)}`;
}

/** "AUD $1.00" / "Rp10.000": the notice's price line, written out (never a float). */
export function formatPrice(currency: "AUD" | "IDR", amountMinor: number): string {
  if (currency === "AUD") {
    const dollars = Math.floor(amountMinor / 100);
    const cents = String(amountMinor % 100).padStart(2, "0");
    return `AUD $${dollars.toLocaleString("en-AU")}.${cents}`;
  }
  return `Rp${amountMinor.toLocaleString("id-ID")}`;
}

/** The wallet history line for a paid invoice (`reward.cash_sim_entry.label`, at most 120 characters). */
export function walletCreditLabel(orgDomain: string): string {
  return `SpamBank: ${orgDomain}`.slice(0, 120);
}

/** The wallet line's external reference: one credit per invoice, ever (reward.cash_sim_entry is unique on it). */
export function walletCreditRef(invoiceId: string): string {
  return `spambank-reach:${invoiceId}`;
}
