import * as z from "zod";

/**
 * WP4: what reaches the avatar's phone number and P.O. Box, and what a business may send to the
 * avatar. While the contacts are demo, every item is `simulated: true`: nothing was dialled or
 * posted, it was written into the member's inbox (by a staff tool, a business message or a postal
 * handover). Email is not here: the avatar's email is its own Spambank mailbox.
 */

/** A text (to the avatar's phone number) or a piece of post (to its P.O. Box). */
export const avatarInboxChannelSchema = z.enum(["text", "post"]);
export type AvatarInboxChannel = z.infer<typeof avatarInboxChannelSchema>;

/** Where an item came from. `vendor` is reserved for the signed inbound route of a real vendor. */
export const avatarInboxSourceSchema = z.enum(["business", "staff_tool", "vendor", "handover"]);
export type AvatarInboxSource = z.infer<typeof avatarInboxSourceSchema>;

export const avatarInboxStateSchema = z.enum(["unread", "read", "forward_requested", "discarded"]);
export type AvatarInboxState = z.infer<typeof avatarInboxStateSchema>;

export const AVATAR_INBOX_BODY_MAX = 2000;
export const AVATAR_INBOX_PAGE_SIZE = 25;

/** One inbox item, as the member sees it. */
export const avatarInboxItemSchema = z.object({
  id: z.uuid(),
  channel: avatarInboxChannelSchema,
  /** A business name, "YourTal", or the demo sender a staff tool chose. */
  senderLabel: z.string().min(1).max(120),
  subject: z.string().max(200),
  body: z.string().min(1).max(AVATAR_INBOX_BODY_MAX),
  /** A demo item: it reached the inbox without touching a real phone or box. */
  simulated: z.boolean(),
  source: avatarInboxSourceSchema,
  state: avatarInboxStateSchema,
  createdAt: z.iso.datetime(),
});
export type AvatarInboxItem = z.infer<typeof avatarInboxItemSchema>;

/**
 * `GET /api/me/avatar/inbox?cursor=`. `available: false` (and no items) while AVATAR_INBOX is off.
 * Discarded items are not listed. `nextCursor` is opaque.
 */
export const avatarInboxPageSchema = z.object({
  available: z.boolean(),
  items: z.array(avatarInboxItemSchema).max(AVATAR_INBOX_PAGE_SIZE),
  nextCursor: z.string().max(200).nullable(),
  unread: z.number().int().min(0),
});
export type AvatarInboxPage = z.infer<typeof avatarInboxPageSchema>;

/** `GET /api/me/avatar/inbox` query. */
export const avatarInboxQuerySchema = z.object({ cursor: z.string().max(200).optional() });

/**
 * `POST /api/me/avatar/inbox/:id/forward`. A demo item cannot be forwarded: nothing was posted or
 * sent, so `forwarded` is false and `reason` says so; the item is unchanged. A real item (a future
 * vendor) goes to `forward_requested`.
 */
export const avatarInboxForwardResultSchema = z.object({
  forwarded: z.boolean(),
  reason: z.enum(["demo_nothing_to_forward"]).nullable(),
  item: avatarInboxItemSchema,
});
export type AvatarInboxForwardResult = z.infer<typeof avatarInboxForwardResultSchema>;

// --- Staff: write a demo item -------------------------------------------------------------------

/**
 * `POST /api/staff/avatar-inbox/simulate`: support and ops write a demo text or piece of post into
 * a member's inbox, the stand-in for a vendor's inbound route. Audited. The member must have an
 * avatar.
 */
export const staffAvatarInboxSimulateSchema = z.object({
  userId: z.string().min(1).max(80),
  channel: avatarInboxChannelSchema,
  senderLabel: z.string().trim().min(1).max(120),
  subject: z.string().trim().max(200).default(""),
  body: z.string().trim().min(1).max(AVATAR_INBOX_BODY_MAX),
});
export type StaffAvatarInboxSimulate = z.infer<typeof staffAvatarInboxSimulateSchema>;

export const staffAvatarInboxSimulatedSchema = z.object({
  id: z.uuid(),
  simulated: z.literal(true),
  createdAt: z.iso.datetime(),
});
export type StaffAvatarInboxSimulated = z.infer<typeof staffAvatarInboxSimulatedSchema>;

// --- Studio: a business messages an avatar -------------------------------------------------------

export const AVATAR_MESSAGE_BODY_MAX = 1000;
/** Limits (OD-11): one message per target per day, and this many per business per day. */
export const AVATAR_MESSAGES_PER_BUSINESS_PER_DAY = 200;

export const avatarMessageChannelSchema = z.enum(["email", "text", "post"]);
export type AvatarMessageChannel = z.infer<typeof avatarMessageChannelSchema>;

/**
 * Who the message is for: exactly one of an entry in the business's competition, a claim on one of
 * its handovers (the holding id), or a prize in one of its competitions (the prize holding id).
 * It must belong to the business; the business never learns who the member is beyond the avatar.
 */
export const avatarMessageTargetSchema = z.union([
  z.object({ entryId: z.uuid() }).strict(),
  z.object({ claimId: z.uuid() }).strict(),
  z.object({ prizeHoldingId: z.uuid() }).strict(),
]);
export type AvatarMessageTarget = z.infer<typeof avatarMessageTargetSchema>;

/** `POST /api/:tenantId/studio/avatar-messages`. */
export const sendAvatarMessageSchema = z.object({
  target: avatarMessageTargetSchema,
  channel: avatarMessageChannelSchema,
  subject: z.string().trim().min(1).max(200),
  body: z.string().trim().min(1).max(AVATAR_MESSAGE_BODY_MAX),
});
export type SendAvatarMessage = z.infer<typeof sendAvatarMessageSchema>;

/**
 * The answer to a business: that it was sent, never where. No address, number or box appears, and
 * `demo` says the text or post went to a demo number or box (a post item, nothing posted).
 */
export const avatarMessageSentSchema = z.object({
  id: z.uuid(),
  channel: avatarMessageChannelSchema,
  state: z.enum(["sent", "recorded"]),
  demo: z.boolean(),
  sentAt: z.iso.datetime(),
});
export type AvatarMessageSent = z.infer<typeof avatarMessageSentSchema>;

export const AVATAR_MESSAGE_ERROR_CODES = [
  "feature_off",
  "target_not_found",
  "avatar_unreachable",
  "message_already_sent_today",
  "business_daily_limit",
] as const;
export type AvatarMessageErrorCode = (typeof AVATAR_MESSAGE_ERROR_CODES)[number];
