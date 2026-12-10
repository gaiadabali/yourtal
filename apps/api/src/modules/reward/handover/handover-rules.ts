import {
  DEFAULT_HANDOVER_METHODS,
  handoverMethodsSchema,
  type HandoverMethod,
} from "@yourtal/contracts/reward/handover-method";
import type { HoldingClaimState } from "@yourtal/contracts/reward/holding-handover";

/**
 * WP3-T4/T5: the pure rules for using a freebie, instant gift or prize. No database here; the
 * services load the facts, ask these functions, and write the result in one transaction.
 */

export const HANDOVER_KINDS = ["freebie", "instant_gift", "prize"] as const;
export type HandoverKind = (typeof HANDOVER_KINDS)[number];

export const COMPETITION_PRIZE_PREFIX = "competition-prize:";

export const isHandoverKind = (kind: string): kind is HandoverKind =>
  (HANDOVER_KINDS as readonly string[]).includes(kind);

/** Everything the rules need to know about one holding. */
export interface HoldingFacts {
  readonly id: string;
  readonly kind: string;
  readonly state: string;
  readonly expiresAt: Date | null;
  readonly externalRef: string;
  readonly campaignId: string | null;
  readonly lineNo: number | null;
  /** `reward.basket_line.handover_methods` of the line that issued it, when there is one. */
  readonly basketMethods: readonly string[] | null;
  /** `competition.competition.prize_handover_methods` of the draw that issued it, when there is one. */
  readonly competitionMethods: readonly string[] | null;
  readonly claimStep: string | null;
}

export type HandoverRefusal =
  "holding_not_open" | "method_not_allowed" | "already_claimed" | "claim_not_sent";

/** The competition a prize holding came from, read off its issue reference. */
export function competitionIdOf(externalRef: string): string | null {
  return externalRef.startsWith(COMPETITION_PRIZE_PREFIX)
    ? externalRef.slice(COMPETITION_PRIZE_PREFIX.length)
    : null;
}

/**
 * The ways the business allows. A competition prize uses its competition's, a basket holding
 * its line's, anything else is the counter only. A value the contract does not recognise falls
 * back to the counter rather than opening a way the business never chose.
 */
export function allowedMethods(
  facts: Pick<
    HoldingFacts,
    "externalRef" | "campaignId" | "lineNo" | "basketMethods" | "competitionMethods"
  >,
): readonly HandoverMethod[] {
  const stored =
    competitionIdOf(facts.externalRef) !== null
      ? facts.competitionMethods
      : facts.campaignId !== null && facts.lineNo !== null
        ? facts.basketMethods
        : null;
  if (stored === null) return DEFAULT_HANDOVER_METHODS;
  const parsed = handoverMethodsSchema.safeParse([...stored]);
  return parsed.success ? parsed.data : DEFAULT_HANDOVER_METHODS;
}

/** A claim that still holds the item: only a cancelled claim lets go. */
export const isLiveClaim = (state: HoldingClaimState | null): boolean =>
  state !== null && state !== "cancelled";

/** Ready, one of the three kinds, and not past its date. */
export function isOpen(facts: HoldingFacts, now: Date): boolean {
  return (
    isHandoverKind(facts.kind) &&
    facts.state === "ready" &&
    (facts.expiresAt === null || facts.expiresAt.getTime() > now.getTime())
  );
}

/** Asking for a counter code. */
export function checkPickup(
  facts: HoldingFacts,
  claim: HoldingClaimState | null,
  now: Date,
): HandoverRefusal | null {
  if (!isOpen(facts, now)) return "holding_not_open";
  if (!allowedMethods(facts).includes("counter")) return "method_not_allowed";
  if (isLiveClaim(claim)) return "already_claimed";
  return null;
}

/** Claiming by post or email. */
export function checkClaim(
  facts: HoldingFacts,
  method: "post" | "email",
  claim: HoldingClaimState | null,
  now: Date,
): HandoverRefusal | null {
  if (!isOpen(facts, now)) return "holding_not_open";
  if (!allowedMethods(facts).includes(method)) return "method_not_allowed";
  if (isLiveClaim(claim)) return "already_claimed";
  return null;
}

/** The member confirming it arrived: only a claim the business has marked sent. */
export function checkReceived(claim: HoldingClaimState): HandoverRefusal | null {
  return claim === "sent" ? null : "claim_not_sent";
}

/** Studio marking it sent: from `requested`; a replay on `sent` is the same answer. */
export function sentTransition(claim: HoldingClaimState): "mark" | "replay" | "refuse" {
  if (claim === "requested") return "mark";
  return claim === "sent" ? "replay" : "refuse";
}

/** What using the item writes: how the holding ends and the history line, as the vault does. */
export interface UseOutcome {
  readonly event: "used" | "claimed";
  readonly eventRef: string;
  readonly prizeStep: "received" | null;
}

export function useOutcome(kind: HandoverKind, holdingId: string): UseOutcome {
  return kind === "prize"
    ? { event: "claimed", eventRef: `prize-received:${holdingId}`, prizeStep: "received" }
    : { event: "used", eventRef: `used:${holdingId}`, prizeStep: null };
}

/** A prize claim starts the vault's second step; same reference as `PrizeVaultService.claim`. */
export const prizeWithBusinessRef = (holdingId: string): string =>
  `prize-with_business:${holdingId}`;
