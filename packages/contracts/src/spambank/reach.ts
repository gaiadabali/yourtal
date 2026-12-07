import * as z from "zod";

/**
 * SpamBank pay-to-reach and group blocking (APP-BUILD-LIST theme 8): the wire shapes for the member's own
 * screens, the sender's pay page and staff. Money is integer minor units with its currency (AUD cents,
 * whole IDR). PAYMENTS ARE SIMULATED: `provider` is always `simulated`.
 *
 * Nothing here carries mail content: a sender sees the invoice reference, its price and dates, never the
 * member's address, subject or body; a member sees a sender's registrable domain and counts floored at the
 * privacy floor.
 */

export const REACH_CURRENCIES = ["AUD", "IDR"] as const;
export type ReachCurrency = (typeof REACH_CURRENCIES)[number];

export const REACH_INVOICE_STATUSES = ["open", "paid", "expired", "void"] as const;
export type ReachInvoiceStatus = (typeof REACH_INVOICE_STATUSES)[number];

export const SENDER_BLOCK_STATUSES = ["watch", "blocked", "appealed", "lifted"] as const;
export type SenderBlockStatus = (typeof SENDER_BLOCK_STATUSES)[number];

/** Where the sender's pay page and its API live; the path carries the domain and its signature. */
export const SPAMBANK_REACH_PREFIX = "/api/spambank/reach";
export const SPAMBANK_REACH_PAGE_PREFIX = "/spambank/pay";
export const REACH_SIG_PATTERN = /^[A-Za-z0-9_-]{22}$/;
export const REACH_REF_PATTERN = /^SB-[A-Z0-9]{10}$/;

const isoDateTime = z.iso.datetime({ offset: true });
const minor = z.number().int().nonnegative();
const domain = z.string().min(1).max(253);

/**
 * A count a member may see. `null` means "fewer than `floor`": the exact number of members behind a
 * vote is never shown below the privacy floor (k >= 10).
 */
const flooredCount = z.number().int().min(10).nullable();

export const reachPriceRuleSchema = z.object({
  currency: z.enum(REACH_CURRENCIES),
  defaultMinor: minor,
  minMinor: minor,
  maxMinor: minor,
  invoiceTtlHours: z.number().int().positive(),
  blockThreshold: z.number().int().min(10),
  privacyFloor: z.number().int().min(10),
});
export type ReachPriceRule = z.infer<typeof reachPriceRuleSchema>;

export const memberInvoiceSchema = z.object({
  ref: z.string().regex(REACH_REF_PATTERN),
  senderDomain: domain,
  currency: z.enum(REACH_CURRENCIES),
  amountMinor: minor,
  status: z.enum(REACH_INVOICE_STATUSES),
  issuedAt: isoDateTime,
  expiresAt: isoDateTime,
  paidAt: isoDateTime.nullable(),
  /** The paid message is back in the Inbox. */
  released: z.boolean(),
});
export type MemberInvoice = z.infer<typeof memberInvoiceSchema>;

/** `GET /api/spambank/me/reach`: the member's price, earnings and recent invoices. */
export const memberReachOverviewSchema = z.object({
  /** False when pay-to-reach is switched off: nothing else then matters. */
  enabled: z.boolean(),
  simulated: z.literal(true),
  rule: reachPriceRuleSchema,
  priceMinor: minor,
  priceIsDefault: z.boolean(),
  earnings: z.object({
    currency: z.enum(REACH_CURRENCIES),
    totalMinor: minor,
    paidInvoices: z.number().int().nonnegative(),
  }),
  invoices: z.array(memberInvoiceSchema),
});
export type MemberReachOverview = z.infer<typeof memberReachOverviewSchema>;

export const setReachPriceRequestSchema = z
  .object({ amountMinor: z.number().int().positive().max(1_000_000_000) })
  .strict();
export type SetReachPriceRequest = z.infer<typeof setReachPriceRequestSchema>;

/** A sender that mailed this member, with the group's state. */
export const memberSenderSchema = z.object({
  senderDomain: domain,
  status: z.enum(SENDER_BLOCK_STATUSES),
  /** This member's own vote. */
  myVote: z.boolean(),
  /** Members who voted to block, or null below the privacy floor. */
  votes: flooredCount,
  lastSeenAt: isoDateTime,
});
export type MemberSender = z.infer<typeof memberSenderSchema>;

export const memberSendersSchema = z.object({
  privacyFloor: z.number().int().min(10),
  votesLeftToday: z.number().int().nonnegative(),
  items: z.array(memberSenderSchema),
});
export type MemberSenders = z.infer<typeof memberSendersSchema>;

export const VOTE_REFUSALS = [
  "not_a_sender_of_yours",
  "daily_vote_limit",
  "already_blocked",
  "not_enabled",
] as const;
export type VoteRefusal = (typeof VOTE_REFUSALS)[number];

export const voteResultSchema = z.object({
  senderDomain: domain,
  myVote: z.boolean(),
  status: z.enum(SENDER_BLOCK_STATUSES),
  votes: flooredCount,
});
export type VoteResult = z.infer<typeof voteResultSchema>;

/** The sender's pay page: open invoices for its domain in one region, and whether it is shut out. */
export const senderInvoiceSchema = z.object({
  ref: z.string().regex(REACH_REF_PATTERN),
  currency: z.enum(REACH_CURRENCIES),
  amountMinor: minor,
  status: z.enum(REACH_INVOICE_STATUSES),
  issuedAt: isoDateTime,
  expiresAt: isoDateTime,
});
export type SenderInvoice = z.infer<typeof senderInvoiceSchema>;

export const senderPageSchema = z.object({
  senderDomain: domain,
  simulated: z.literal(true),
  /** Blocked by members in at least one region: no payment is taken, an appeal is possible. */
  blocked: z.boolean(),
  appealOpen: z.boolean(),
  invoices: z.array(senderInvoiceSchema),
});
export type SenderPage = z.infer<typeof senderPageSchema>;

export const senderPayRequestSchema = z
  .object({
    ref: z.string().regex(REACH_REF_PATTERN),
    /** Client-made, 16-64 url-safe characters: a retried click pays once. */
    idempotencyKey: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/),
  })
  .strict();
export type SenderPayRequest = z.infer<typeof senderPayRequestSchema>;

export const PAY_OUTCOMES = [
  "paid",
  "already_paid",
  "failed",
  "expired",
  "void",
  "blocked",
  "not_found",
] as const;
export type PayOutcome = (typeof PAY_OUTCOMES)[number];

export const senderPayResultSchema = z.object({
  outcome: z.enum(PAY_OUTCOMES),
  ref: z.string(),
  simulated: z.literal(true),
});
export type SenderPayResult = z.infer<typeof senderPayResultSchema>;

export const senderAppealRequestSchema = z
  .object({
    contactEmail: z.email().max(254),
    reason: z.string().trim().min(20).max(2000),
  })
  .strict();
export type SenderAppealRequest = z.infer<typeof senderAppealRequestSchema>;

/** Staff: senders the group shut out, with the appeal if any. No member identity. */
export const staffSenderBlockSchema = z.object({
  senderDomain: domain,
  status: z.enum(SENDER_BLOCK_STATUSES),
  votes: z.number().int().nonnegative(),
  blockedAt: isoDateTime.nullable(),
  thresholdAtBlock: z.number().int().nullable(),
  appealContact: z.string().nullable(),
  appealReason: z.string().nullable(),
  appealedAt: isoDateTime.nullable(),
  decidedAt: isoDateTime.nullable(),
  decisionReason: z.string().nullable(),
});
export type StaffSenderBlock = z.infer<typeof staffSenderBlockSchema>;

export const staffSenderBlocksSchema = z.object({ items: z.array(staffSenderBlockSchema) });
export type StaffSenderBlocks = z.infer<typeof staffSenderBlocksSchema>;

export const staffBlockDecisionSchema = z
  .object({
    outcome: z.enum(["lift", "uphold"]),
    reason: z.string().trim().min(5).max(500),
  })
  .strict();
export type StaffBlockDecision = z.infer<typeof staffBlockDecisionSchema>;
