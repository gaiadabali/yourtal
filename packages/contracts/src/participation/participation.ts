/**
 * Every-channel participation (APP-BUILD-LIST theme 4, owner 2026-12-07): a
 * business pays per participation in TV, radio, print, direct mail, text,
 * sampling and events as well as online. Off-line, a code is the proof: the
 * member enters it in the app, and from there the same end quiz and reward
 * basket apply as for an online watch. Dependency-free, so client code can
 * use it without pulling in Zod.
 */

/** `online` is the existing in-app watch; every other channel proves participation by code. */
export const PARTICIPATION_CHANNELS = [
  "online",
  "text_reply",
  "print_code",
  "direct_mail",
  "event_scan",
  "sampling",
  "broadcast_response",
] as const;
export type ParticipationChannel = (typeof PARTICIPATION_CHANNELS)[number];

/** Where a `broadcast_response` batch was said (WP5-T5); only that channel carries one. */
export const BROADCAST_MEDIA = ["tv", "radio"] as const;
export type BroadcastMedium = (typeof BROADCAST_MEDIA)[number];

export const CODE_CHANNELS = PARTICIPATION_CHANNELS.filter(
  (channel): channel is Exclude<ParticipationChannel, "online"> => channel !== "online",
);

/**
 * `one_use`: each code works once, for one member (print inserts, direct
 * mail, event scans). `per_member`: one code shared by everyone, once per
 * member (said on TV or radio, printed in a newspaper ad).
 */
export const CODE_KINDS = ["one_use", "per_member"] as const;
export type CodeKind = (typeof CODE_KINDS)[number];

/**
 * A redemption's state. `verified`: the code was good and the member may
 * take the quiz. `completed`: the quiz was answered and the reward settled.
 * `voided`: the business or staff voided it before it was completed.
 */
export const REDEMPTION_STATES = ["verified", "completed", "voided"] as const;
export type RedemptionState = (typeof REDEMPTION_STATES)[number];

/** Why a code was refused. One answer for "no such code" and "not yours to see", so codes cannot be probed. */
export const REDEEM_REFUSALS = [
  "invalid_code",
  "code_used",
  "already_redeemed",
  "campaign_not_running",
  "wrong_region",
] as const;
export type RedeemRefusal = (typeof REDEEM_REFUSALS)[number];

/** Codes are 10 characters from an alphabet without 0/O/1/I/L, shown as XXXXX-XXXXX. */
export const CODE_ALPHABET = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";
export const CODE_LENGTH = 10;

/** Upper-cases and strips spaces and dashes: what a member types is matched, not how. */
export function normaliseCode(input: string): string {
  return input.toUpperCase().replace(/[\s-]/g, "");
}

export function isWellFormedCode(input: string): boolean {
  const code = normaliseCode(input);
  if (code.length !== CODE_LENGTH) return false;
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false;
  return true;
}

/** `ABCDE23456` shown as `ABCDE-23456`. */
export function displayCode(code: string): string {
  const clean = normaliseCode(code);
  return `${clean.slice(0, 5)}-${clean.slice(5)}`;
}

/** The most codes one batch may hold; a bigger print run is several batches. */
export const MAX_BATCH_SIZE = 5_000;

/** `POST /api/participation/redeem` answer. */
export interface RedeemResult {
  readonly redemptionId: string;
  readonly campaignId: string;
  readonly channel: ParticipationChannel;
  readonly state: RedemptionState;
  /** Null until the member opens the campaign (`/watch/{campaignId}`): starting it attaches the session. */
  readonly sessionId: string | null;
}
