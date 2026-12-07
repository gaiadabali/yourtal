import { randomBytes } from "node:crypto";
import { AUTOREPLY_FROM_NAME, autoreplyMessageId } from "../autoreply/message";
import type { BuiltMessage } from "../autoreply/message";
import {
  cleanMessageId,
  mailbox,
  messageIdListHeader,
  quotedPrintable,
  rfc5322Date,
  unstructuredHeader,
} from "../autoreply/mime";
import type { OptoutLinks } from "../autoreply/optout";
import { formatPrice } from "./rules";

/**
 * The pay-to-reach notice: an invoice-STYLE message to an authenticated bulk sender, naming the member's
 * price to open its message and a pay link. It rides on the auto-reply's guards (authenticated bulk sender
 * only, never no-reply or bounces, one per domain per 30 days, daily cap, kill switch, opt-out).
 *
 * Spam Act 2003 (PLAN.md section 6) and ACL s 40/43 checks, enforced by `noticeGuardrails()` and its test:
 * accurate sender identity (GOD, ABN line, contact), a working one-click unsubscribe, plain text with no
 * tracking and no images, and an explicit statement that NOTHING IS OWED (asserting a right to payment
 * for unsolicited services is an offence; this is an offer to open, not a bill). No member address, name,
 * subject or body appears in it. The wording is a DRAFT for the owner to approve before `live`.
 */

export interface NoticeInput {
  readonly id: string;
  readonly replyDomain: string;
  readonly to: string;
  readonly redirectedFrom?: string;
  readonly originalMessageIds: readonly string[];
  readonly originalReferences: readonly string[];
  readonly optout: OptoutLinks;
  readonly payPage: string;
  readonly invoice: {
    readonly ref: string;
    readonly currency: "AUD" | "IDR";
    readonly amountMinor: number;
    readonly expiresAt: Date;
  };
  readonly abnLine: string;
  readonly contactEmail: string;
  readonly date: Date;
}

export const NOTICE_SUBJECT_PREFIX = "Price to open your message";
/** The lines the guardrail test requires, word for word. */
export const NOTHING_OWED_LINE =
  "This is not a bill. Nothing is owed, and nothing happens if you do not pay.";
export const SIMULATED_LINE = "Payments are simulated on this service: no real money moves.";

export function noticeText(input: NoticeInput): { subject: string; body: string } {
  const price = formatPrice(input.invoice.currency, input.invoice.amountMinor);
  const until = input.invoice.expiresAt.toISOString().slice(0, 16).replace("T", " ");
  const subject = `${NOTICE_SUBJECT_PREFIX} (${input.invoice.ref})`;
  const body = [
    "Hello,",
    "",
    "Your message reached a SpamBank member. SpamBank members choose what it costs a",
    "business to reach their inbox. Your message is held in their Junk folder.",
    "",
    `Reference: ${input.invoice.ref}`,
    `Price to open: ${price}`,
    `Offer open until: ${until} UTC`,
    "",
    `To have it moved to their inbox, pay here: ${input.payPage}`,
    "",
    NOTHING_OWED_LINE,
    "If the offer lapses, the message stays in Junk.",
    SIMULATED_LINE,
    "",
    "We never share the member's identity or the contents of anyone's mail.",
    "Senders that members repeatedly refuse can be shut out by the group; the page above",
    "also lets you ask for a review.",
    "",
    `To stop these notices for your domain: ${input.optout.page}`,
    "",
    `Sent by GOD (Global Omni Data), operator of SpamBank. ${input.abnLine}`,
    `Contact: ${input.contactEmail}`,
    "",
  ].join("\n");
  return { subject, body };
}

function boundaryless(): string {
  return randomBytes(4).toString("hex");
}

export function buildNoticeMessage(input: NoticeInput): BuiltMessage {
  const { subject, body } = noticeText(input);
  const messageId = autoreplyMessageId(input.id, input.replyDomain);
  const original = input.originalMessageIds
    .map(cleanMessageId)
    .filter((id): id is string => id !== null);
  const references = [
    ...input.originalReferences.map(cleanMessageId).filter((id): id is string => id !== null),
    ...original,
  ]
    .filter((id, index, all) => all.indexOf(id) === index)
    .slice(-10);
  const headers = [
    `From: ${mailbox(AUTOREPLY_FROM_NAME, `reply@${input.replyDomain}`)}`,
    `To: <${input.to}>`,
    unstructuredHeader("Subject", subject),
    `Date: ${rfc5322Date(input.date)}`,
    `Message-ID: <${messageId}>`,
    ...(original[0] === undefined ? [] : [`In-Reply-To: <${original[0]}>`]),
    ...(references.length === 0 ? [] : [messageIdListHeader("References", references)]),
    "Auto-Submitted: auto-replied",
    "X-Auto-Response-Suppress: All",
    `List-Unsubscribe: <${input.optout.oneClick}>`,
    "List-Unsubscribe-Post: List-Unsubscribe=One-Click",
    `X-Spambank-Notice: pay-to-reach; ref=${input.invoice.ref}; n=${boundaryless()}`,
    ...(input.redirectedFrom === undefined
      ? []
      : [`X-Spambank-Redirected-From: <${input.redirectedFrom}>`]),
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: quoted-printable",
  ];
  return {
    raw: [...headers, "", quotedPrintable(body), ""].join("\r\n"),
    messageId,
    subject,
  };
}

/**
 * The Spam Act / ACL guardrails as a check on a built notice. Returns the problems found (empty = ok).
 * The worker refuses to send a notice that fails it.
 */
export function noticeGuardrails(
  raw: string,
  forbidden: { readonly memberAddress: string },
): string[] {
  const problems: string[] = [];
  const decoded = raw
    .replace(/=\r\n/g, "")
    .replace(/=([0-9A-F]{2})/g, (_m, hex: string) => String.fromCharCode(Number.parseInt(hex, 16)));
  if (
    !/^List-Unsubscribe: <https:\/\//m.test(raw) &&
    !/^List-Unsubscribe: <http:\/\/localhost/m.test(raw)
  )
    problems.push("no one-click unsubscribe");
  if (!/^List-Unsubscribe-Post: List-Unsubscribe=One-Click$/m.test(raw))
    problems.push("no RFC 8058 header");
  if (!/^Auto-Submitted: auto-replied$/m.test(raw)) problems.push("not marked automatic");
  if (!decoded.includes(NOTHING_OWED_LINE)) problems.push("does not say nothing is owed");
  if (!decoded.includes("GOD (Global Omni Data)")) problems.push("no sender identity");
  if (!/Contact: \S+@\S+/.test(decoded)) problems.push("no contact address");
  if (/<img|https?:\/\/[^\s]*\.(png|gif|jpg)/i.test(decoded))
    problems.push("carries an image or pixel");
  if (decoded.toLowerCase().includes(forbidden.memberAddress.toLowerCase()))
    problems.push("names the member's address");
  return problems;
}
