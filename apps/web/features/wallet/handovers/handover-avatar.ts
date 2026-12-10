import type { Avatar, AvatarContact } from "@yourtal/contracts/avatar/avatar";

/** One avatar handle as the claim sheet shows it: the value, and whether it is a demo one. */
export interface HandoverContact {
  readonly value: string;
  readonly simulated: boolean;
}

/**
 * Only what a post or email claim hands the business: the avatar's name, email and P.O. Box.
 * The phone, the regeneration allowance and anything about the person stay out of the client.
 */
export interface HandoverAvatar {
  readonly name: string;
  readonly email: HandoverContact | null;
  readonly poBox: HandoverContact | null;
}

const issued = (contact: AvatarContact): HandoverContact | null =>
  contact.state === "issued" ? { value: contact.value, simulated: contact.simulated } : null;

export function toHandoverAvatar(avatar: Avatar): HandoverAvatar {
  return { name: avatar.name, email: issued(avatar.email), poBox: issued(avatar.poBox) };
}

/** The API's own refusal codes (`handover-actions.ts`); anything else reads as a plain failure. */
const KNOWN_CODES = [
  "feature_off",
  "method_not_allowed",
  "already_claimed",
  "avatar_email_needed",
  "avatar_po_box_needed",
  "not_found",
] as const;

export type HandoverErrorKey = (typeof KNOWN_CODES)[number] | "failed";

export function handoverErrorKey(code: string): HandoverErrorKey {
  return (KNOWN_CODES as readonly string[]).includes(code) ? (code as HandoverErrorKey) : "failed";
}
