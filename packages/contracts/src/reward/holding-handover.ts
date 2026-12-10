import * as z from "zod";
import { businessFacingMemberSchema } from "../avatar/avatar";
import { handoverMethodSchema } from "./handover-method";
import { holdingKindSchema } from "./reward-instrument";

/**
 * WP3-T4 to T6: how a member uses a freebie, instant gift or prize. Three ways, chosen by the
 * business per line (and per competition prize):
 *
 *  - counter: the member makes a short code, the business's paired counter device captures it;
 *  - post or email: the member claims it, the business sees the AVATAR's details only
 *    (`businessFacingMemberSchema`; a demo P.O. Box reaches the business as null), marks it sent,
 *    and the member confirms it arrived.
 *
 * Every response here that reaches a business names the member by avatar only.
 */

// --- Counter pickup -------------------------------------------------------------------------

/** How long a pickup code works. */
export const PICKUP_CODE_TTL_MINUTES = 15;

/** `POST /api/wallet/holdings/:id/pickup`: the code is shown once and never stored. */
export const holdingPickupCodeSchema = z.object({
  holdingId: z.uuid(),
  title: z.string(),
  code: z.string().min(6).max(32),
  expiresAt: z.iso.datetime(),
});
export type HoldingPickupCode = z.infer<typeof holdingPickupCodeSchema>;

/** `POST /api/counter/pickups/lookup` and `/capture`. */
export const counterPickupSchema = z.object({ code: z.string().trim().min(6).max(32) });
export type CounterPickup = z.infer<typeof counterPickupSchema>;

export const counterPickupStateSchema = z.enum(["issued", "captured"]);

/**
 * What the counter sees: the item and the avatar's name. Nothing else about the member.
 * `businessFacingMemberSchema` is not used whole on purpose: a counter needs the name only.
 */
export const counterPickupResultSchema = z.object({
  pickupId: z.uuid(),
  itemTitle: z.string(),
  itemKind: holdingKindSchema,
  quantity: z.number().int().min(1),
  avatarName: businessFacingMemberSchema.shape.avatarName,
  state: counterPickupStateSchema,
});
export type CounterPickupResult = z.infer<typeof counterPickupResultSchema>;

// --- Post and email claims -------------------------------------------------------------------

export const claimMethodSchema = z.enum(["post", "email"]);
export type ClaimMethod = z.infer<typeof claimMethodSchema>;

export const holdingClaimStateSchema = z.enum(["requested", "sent", "received", "cancelled"]);
export type HoldingClaimState = z.infer<typeof holdingClaimStateSchema>;

/** `POST /api/wallet/holdings/:id/claim`. */
export const claimHoldingSchema = z.object({ method: claimMethodSchema });
export type ClaimHolding = z.infer<typeof claimHoldingSchema>;

/** The member's view of their claim. */
export const holdingClaimViewSchema = z.object({
  holdingId: z.uuid(),
  method: claimMethodSchema,
  state: holdingClaimStateSchema,
  /** Post claims only: the avatar's P.O. Box is a demo one, so nothing can actually be posted. */
  demoAddress: z.boolean(),
  createdAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
  receivedAt: z.iso.datetime().nullable(),
});
export type HoldingClaimView = z.infer<typeof holdingClaimViewSchema>;

/**
 * Added to each freebie, gift and prize in `GET /api/wallet/holdings` while REWARD_HANDOVERS is on:
 * the ways the business allows and the claim so far, if any.
 */
export const walletHoldingHandoverSchema = z.object({
  methods: z.array(handoverMethodSchema).min(1),
  claim: holdingClaimViewSchema.nullable(),
});
export type WalletHoldingHandover = z.infer<typeof walletHoldingHandoverSchema>;

// --- The business's handover queue ------------------------------------------------------------

export const studioHandoverTabSchema = z.enum(["to_send", "sent", "done"]);
export type StudioHandoverTab = z.infer<typeof studioHandoverTabSchema>;

/** Which tab a claim state belongs to. A cancelled claim is on none. */
export function handoverTabOf(state: HoldingClaimState): StudioHandoverTab | null {
  if (state === "requested") return "to_send";
  if (state === "sent") return "sent";
  if (state === "received") return "done";
  return null;
}

export const studioHandoverSchema = z.object({
  holdingId: z.uuid(),
  itemTitle: z.string(),
  itemKind: z.enum(["freebie", "prize", "instant_gift"]),
  quantity: z.number().int().min(1),
  /** A prize won in one of the business's competitions, or a line of its campaign basket. */
  source: z.enum(["campaign", "competition"]),
  method: claimMethodSchema,
  state: holdingClaimStateSchema,
  /** The avatar and only the avatar; a demo P.O. Box (or phone) is null here. */
  avatar: businessFacingMemberSchema,
  /** Post claims: the avatar's P.O. Box is a demo one, so there is nothing to post. */
  addressIsDemo: z.boolean(),
  requestedAt: z.iso.datetime(),
  sentAt: z.iso.datetime().nullable(),
  receivedAt: z.iso.datetime().nullable(),
});
export type StudioHandover = z.infer<typeof studioHandoverSchema>;

/** `GET /api/:tenantId/studio/handovers?tab=`. */
export const studioHandoverListSchema = z.object({
  /** Whether handovers are switched on for this deployment. */
  available: z.boolean(),
  /** Whether Studio shows "Message avatar" (AVATAR_MESSAGES and AVATAR_INBOX both on). */
  messagesAvailable: z.boolean(),
  handovers: z.array(studioHandoverSchema),
});
export type StudioHandoverList = z.infer<typeof studioHandoverListSchema>;
