import { randomUUID } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import type {
  MemberInvoice,
  PayOutcome,
  ReachInvoiceStatus,
  SenderInvoice,
} from "@yourtal/contracts/spambank/reach";
import type { MailboxRow, Queryable } from "../ingest/db";
import { newInvoiceRef, payable, walletCreditLabel, walletCreditRef } from "./rules";
import type { PriceRule } from "./rules";
import type { ReachPaymentProvider } from "./simulated-payments";

/**
 * Pay-to-reach invoices and their (simulated) payment. One invoice per held message; paying it moves the
 * money to the member's wallet as one simulated cash line in the SAME transaction, so an invoice is never
 * paid without the credit, nor credited twice (`reward.cash_sim_entry.external_ref` is unique).
 */

type Region = MailboxRow["region"];

interface RuleRow {
  currency: "AUD" | "IDR";
  default_price_minor: string;
  min_price_minor: string;
  max_price_minor: string;
  invoice_ttl_hours: number;
  block_threshold: number;
  privacy_floor: number;
  votes_per_day: number;
}

export async function loadRule(db: Queryable, region: Region): Promise<PriceRule> {
  const { rows } = await db.query<RuleRow>(
    `SELECT currency, default_price_minor, min_price_minor, max_price_minor, invoice_ttl_hours,
            block_threshold, privacy_floor, votes_per_day
       FROM spambank.reach_rule WHERE region = $1`,
    [region],
  );
  const row = rows[0];
  if (row === undefined) throw new Error(`no pay-to-reach rule for region ${region}`);
  return {
    currency: row.currency,
    defaultMinor: Number(row.default_price_minor),
    minMinor: Number(row.min_price_minor),
    maxMinor: Number(row.max_price_minor),
    invoiceTtlHours: row.invoice_ttl_hours,
    blockThreshold: row.block_threshold,
    privacyFloor: row.privacy_floor,
    votesPerDay: row.votes_per_day,
  };
}

/** The member's price, or the region's default while they have not set one. */
export async function memberPrice(
  db: Queryable,
  mailboxId: string,
  rule: PriceRule,
): Promise<{ readonly amountMinor: number; readonly isDefault: boolean }> {
  const { rows } = await db.query<{ amount_minor: string }>(
    "SELECT amount_minor FROM spambank.reach_price WHERE mailbox_id = $1",
    [mailboxId],
  );
  const set = rows[0];
  if (set === undefined) return { amountMinor: rule.defaultMinor, isDefault: true };
  // A price set under older, wider bounds is clamped to today's.
  const amount = Math.min(Math.max(Number(set.amount_minor), rule.minMinor), rule.maxMinor);
  return { amountMinor: amount, isDefault: false };
}

/** The caller has checked the amount against the rule (`checkPrice`). */
export async function setMemberPrice(
  db: Queryable,
  mailbox: Pick<MailboxRow, "id" | "region">,
  rule: PriceRule,
  amountMinor: number,
  now: Date,
): Promise<void> {
  await db.query(
    `INSERT INTO spambank.reach_price (mailbox_id, region, currency, amount_minor, updated_at)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (mailbox_id) DO UPDATE SET amount_minor = EXCLUDED.amount_minor, updated_at = EXCLUDED.updated_at`,
    [mailbox.id, mailbox.region, rule.currency, amountMinor, now],
  );
}

export interface IssuedInvoice {
  readonly id: string;
  readonly ref: string;
  readonly currency: "AUD" | "IDR";
  readonly amountMinor: number;
  readonly status: ReachInvoiceStatus;
  readonly expiresAt: Date;
  readonly created: boolean;
}

interface InvoiceRow {
  id: string;
  ref: string;
  currency: "AUD" | "IDR";
  amount_minor: string;
  status: ReachInvoiceStatus;
  expires_at: Date;
}

/** Idempotent per (mailbox, message): a re-run finds the invoice the first run issued. */
export async function issueInvoice(
  db: Queryable,
  input: {
    readonly mailbox: Pick<MailboxRow, "id" | "region">;
    readonly emailId: string;
    readonly orgDomain: string;
    readonly now: Date;
  },
): Promise<IssuedInvoice> {
  const rule = await loadRule(db, input.mailbox.region);
  const price = await memberPrice(db, input.mailbox.id, rule);
  const expires = new Date(input.now.getTime() + rule.invoiceTtlHours * 3_600_000);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    try {
      const inserted = await db.query<InvoiceRow>(
        `INSERT INTO spambank.reach_invoice
           (id, ref, mailbox_id, region, email_id, org_domain, currency, amount_minor, issued_at, expires_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
         ON CONFLICT (mailbox_id, email_id) DO NOTHING
         RETURNING id, ref, currency, amount_minor, status, expires_at`,
        [
          randomUUID(),
          newInvoiceRef(),
          input.mailbox.id,
          input.mailbox.region,
          input.emailId,
          input.orgDomain,
          rule.currency,
          price.amountMinor,
          input.now,
          expires,
        ],
      );
      const row = inserted.rows[0];
      if (row !== undefined) return toIssued(row, true);
      break;
    } catch (error) {
      // A reference collision (1 in 32^10) is retried with a new one; anything else is real.
      if (constraintOf(error) !== "reach_invoice_ref_key") throw error;
    }
  }
  const existing = await db.query<InvoiceRow>(
    `SELECT id, ref, currency, amount_minor, status, expires_at
       FROM spambank.reach_invoice WHERE mailbox_id = $1 AND email_id = $2`,
    [input.mailbox.id, input.emailId],
  );
  const row = existing.rows[0];
  if (row === undefined) throw new Error("invoice neither inserted nor found");
  return toIssued(row, false);
}

function toIssued(row: InvoiceRow, created: boolean): IssuedInvoice {
  return {
    id: row.id,
    ref: row.ref,
    currency: row.currency,
    amountMinor: Number(row.amount_minor),
    status: row.status,
    expiresAt: row.expires_at,
    created,
  };
}

function constraintOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const value: unknown = Reflect.get(error, "constraint");
  return typeof value === "string" ? value : undefined;
}

export async function listMemberInvoices(
  db: Queryable,
  mailboxId: string,
  limit = 50,
): Promise<MemberInvoice[]> {
  const { rows } = await db.query<{
    ref: string;
    org_domain: string;
    currency: "AUD" | "IDR";
    amount_minor: string;
    status: ReachInvoiceStatus;
    issued_at: Date;
    expires_at: Date;
    paid_at: Date | null;
    released_at: Date | null;
  }>(
    `SELECT ref, org_domain, currency, amount_minor, status, issued_at, expires_at, paid_at, released_at
       FROM spambank.reach_invoice WHERE mailbox_id = $1 ORDER BY issued_at DESC LIMIT $2`,
    [mailboxId, limit],
  );
  return rows.map((row) => ({
    ref: row.ref,
    senderDomain: row.org_domain,
    currency: row.currency,
    amountMinor: Number(row.amount_minor),
    status: row.status,
    issuedAt: row.issued_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
    paidAt: row.paid_at?.toISOString() ?? null,
    released: row.released_at !== null,
  }));
}

export async function memberEarnings(
  db: Queryable,
  mailboxId: string,
): Promise<{ readonly totalMinor: number; readonly paidInvoices: number }> {
  const { rows } = await db.query<{ total: string | null; n: string }>(
    `SELECT sum(amount_minor) AS total, count(*) AS n
       FROM spambank.reach_invoice WHERE mailbox_id = $1 AND status = 'paid'`,
    [mailboxId],
  );
  return { totalMinor: Number(rows[0]?.total ?? 0), paidInvoices: Number(rows[0]?.n ?? 0) };
}

/** The sender's page: its open invoices (any region). No mailbox, message or member detail. */
export async function senderInvoices(db: Queryable, orgDomain: string): Promise<SenderInvoice[]> {
  const { rows } = await db.query<{
    ref: string;
    currency: "AUD" | "IDR";
    amount_minor: string;
    status: ReachInvoiceStatus;
    issued_at: Date;
    expires_at: Date;
  }>(
    `SELECT ref, currency, amount_minor, status, issued_at, expires_at
       FROM spambank.reach_invoice
      WHERE org_domain = $1 AND status = 'open' AND expires_at > now()
      ORDER BY issued_at DESC LIMIT 200`,
    [orgDomain],
  );
  return rows.map((row) => ({
    ref: row.ref,
    currency: row.currency,
    amountMinor: Number(row.amount_minor),
    status: row.status,
    issuedAt: row.issued_at.toISOString(),
    expiresAt: row.expires_at.toISOString(),
  }));
}

/** Blocked, or under appeal (still blocked), in this region. */
export async function isShutOut(
  db: Queryable,
  region: Region,
  orgDomain: string,
): Promise<boolean> {
  const { rows } = await db.query<{ status: string }>(
    "SELECT status FROM spambank.sender_block WHERE region = $1 AND org_domain = $2",
    [region, orgDomain],
  );
  const status = rows[0]?.status;
  return status === "blocked" || status === "appealed";
}

export interface PayInput {
  readonly orgDomain: string;
  readonly ref: string;
  readonly idempotencyKey: string;
  readonly provider: ReachPaymentProvider;
  readonly now: Date;
}

/**
 * The payment state machine, in one transaction on the invoice row:
 * a repeated idempotency key answers what the first call did; then the invoice must be `open`, unexpired
 * and its sender not shut out; a `pending` payment is written, the provider is asked, and on success the
 * payment, the invoice and the wallet credit are written together. A failed charge leaves the invoice open.
 */
export async function payInvoice(pool: Pool, input: PayInput): Promise<PayOutcome> {
  const db = await pool.connect();
  let broken = false;
  try {
    await db.query("BEGIN");
    const outcome = await payInTransaction(db, input);
    await db.query("COMMIT");
    return outcome;
  } catch (error) {
    broken = true;
    await db.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    db.release(broken);
  }
}

async function payInTransaction(db: PoolClient, input: PayInput): Promise<PayOutcome> {
  const repeat = await db.query<{ status: string; ref: string }>(
    `SELECT p.status, i.ref FROM spambank.reach_payment p
       JOIN spambank.reach_invoice i ON i.id = p.invoice_id
      WHERE p.idempotency_key = $1`,
    [input.idempotencyKey],
  );
  const seen = repeat.rows[0];
  if (seen !== undefined) {
    if (seen.ref !== input.ref) return "not_found";
    return seen.status === "succeeded" ? "already_paid" : "failed";
  }

  const found = await db.query<{
    id: string;
    mailbox_id: string;
    region: Region;
    currency: "AUD" | "IDR";
    amount_minor: string;
    status: ReachInvoiceStatus;
    expires_at: Date;
  }>(
    `SELECT id, mailbox_id, region, currency, amount_minor, status, expires_at
       FROM spambank.reach_invoice WHERE ref = $1 AND org_domain = $2 FOR UPDATE`,
    [input.ref, input.orgDomain],
  );
  const invoice = found.rows[0];
  if (invoice === undefined) return "not_found";
  const state = payable({ status: invoice.status, expiresAt: invoice.expires_at }, input.now);
  if (state === "paid") return "already_paid";
  if (state === "void") return "void";
  if (state === "expired") {
    await db.query(
      "UPDATE spambank.reach_invoice SET status = 'expired' WHERE id = $1 AND status = 'open'",
      [invoice.id],
    );
    return "expired";
  }
  if (await isShutOut(db, invoice.region, input.orgDomain)) return "blocked";

  const amountMinor = Number(invoice.amount_minor);
  const paymentId = randomUUID();
  await db.query(
    `INSERT INTO spambank.reach_payment (id, invoice_id, provider, status, currency, amount_minor, idempotency_key, created_at)
     VALUES ($1, $2, $3, 'pending', $4, $5, $6, $7)`,
    [
      paymentId,
      invoice.id,
      input.provider.name,
      invoice.currency,
      amountMinor,
      input.idempotencyKey,
      input.now,
    ],
  );
  const charge = await input.provider.charge({
    paymentId,
    currency: invoice.currency,
    amountMinor,
    reference: input.ref,
  });
  if (!charge.ok) {
    await db.query(
      `UPDATE spambank.reach_payment SET status = 'failed', failure_code = $2, settled_at = $3
        WHERE id = $1 AND status = 'pending'`,
      [paymentId, charge.code, input.now],
    );
    return "failed";
  }
  await db.query(
    `UPDATE spambank.reach_payment SET status = 'succeeded', settled_at = $2 WHERE id = $1 AND status = 'pending'`,
    [paymentId, input.now],
  );
  await db.query(
    "UPDATE spambank.reach_invoice SET status = 'paid', paid_at = $2 WHERE id = $1 AND status = 'open'",
    [invoice.id, input.now],
  );
  // The wallet contract (docs in reach/README.md): one simulated cash line per paid invoice.
  await db.query(
    `INSERT INTO reward.cash_sim_entry
       (user_id, region, currency, amount_minor, kind, campaign_id, external_ref, created_at, available_at,
        label)
     SELECT m.user_id, m.region, $2, $3, 'earn', NULL, $4, $5, $5, $6
       FROM spambank.mailbox m WHERE m.id = $1
     ON CONFLICT (external_ref) DO NOTHING`,
    [
      invoice.mailbox_id,
      invoice.currency,
      amountMinor,
      walletCreditRef(invoice.id),
      input.now,
      walletCreditLabel(input.orgDomain),
    ],
  );
  return "paid";
}

/** Unpaid invoices past their expiry. The message simply stays in Junk. */
export async function expireDue(db: Queryable, now: Date): Promise<number> {
  const result = await db.query(
    "UPDATE spambank.reach_invoice SET status = 'expired' WHERE status = 'open' AND expires_at <= $1",
    [now],
  );
  return result.rowCount ?? 0;
}

export interface PendingRelease {
  readonly invoiceId: string;
  readonly mailbox: MailboxRow;
  readonly emailId: string;
}

/** Paid invoices whose message is not yet back in the Inbox. */
export async function pendingReleases(db: Queryable, limit = 50): Promise<PendingRelease[]> {
  const { rows } = await db.query<MailboxRow & { invoice_id: string; email_id: string }>(
    `SELECT i.id AS invoice_id, i.email_id, m.id, m.user_id, m.region, m.local_part, m.domain,
            m.stalwart_account_id, m.junk_mailbox_id, m.status, m.statements_to_snapapp,
            m.new_mail_alerts, m.email_state
       FROM spambank.reach_invoice i JOIN spambank.mailbox m ON m.id = i.mailbox_id
      WHERE i.status = 'paid' AND i.released_at IS NULL AND m.status = 'active'
      ORDER BY i.paid_at LIMIT $1`,
    [limit],
  );
  return rows.map(({ invoice_id, email_id, ...mailbox }) => ({
    invoiceId: invoice_id,
    emailId: email_id,
    mailbox,
  }));
}

export async function markReleased(db: Queryable, invoiceId: string, now: Date): Promise<void> {
  await db.query(
    "UPDATE spambank.reach_invoice SET released_at = $2 WHERE id = $1 AND status = 'paid' AND released_at IS NULL",
    [invoiceId, now],
  );
}

/** Every open invoice from a sender the group shut out (or that opted out) in a region is voided. */
export async function voidOpenInvoices(
  db: Queryable,
  region: Region | null,
  orgDomain: string,
  reason: "sender_blocked" | "opted_out",
): Promise<number> {
  const result = await db.query(
    `UPDATE spambank.reach_invoice SET status = 'void', void_reason = $3
      WHERE org_domain = $2 AND status = 'open' AND ($1::text IS NULL OR region = $1)`,
    [region, orgDomain, reason],
  );
  return result.rowCount ?? 0;
}
