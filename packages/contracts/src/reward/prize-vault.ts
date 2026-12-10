import * as z from "zod";

/**
 * The prize vault (docs/16 AA6): every prize a member holds, with the steps
 * to claim it and the date it lapses. The business fulfils it; the member
 * deals with the business through the avatar only.
 *
 *   to_claim -> with_business -> received
 *
 * The member confirms the avatar details the business will use (the prize is
 * then with the business) and later marks it received. There is no
 * business-side fulfilment screen yet, so nothing sits between the two.
 */
export const PRIZE_CLAIM_STEPS = ["to_claim", "with_business", "received"] as const;
export const prizeClaimStepSchema = z.enum(PRIZE_CLAIM_STEPS);
export type PrizeClaimStep = z.infer<typeof prizeClaimStepSchema>;

export const prizeClaimActionSchema = z.object({
  action: z.enum(["confirm_details", "mark_received"]),
});
export type PrizeClaimAction = z.infer<typeof prizeClaimActionSchema>;

export const vaultPrizeSchema = z.object({
  holdingId: z.uuid(),
  title: z.string(),
  businessName: z.string().optional(),
  step: prizeClaimStepSchema,
  state: z.enum(["ready", "used", "expired", "void"]),
  earnedAt: z.iso.datetime(),
  /** Claim by this date; null when the line set no end. */
  claimBy: z.iso.datetime().nullable(),
  /** Whole days left to claim, never below zero; null with no end date. */
  daysLeft: z.number().int().min(0).nullable(),
  /** True when the prize came from a demo draw (a competition run without a permit). */
  simulated: z.boolean(),
});
export type VaultPrize = z.infer<typeof vaultPrizeSchema>;

export const prizeVaultSchema = z.object({ prizes: z.array(vaultPrizeSchema) });
export type PrizeVault = z.infer<typeof prizeVaultSchema>;

/** The step after an action, or null when the action does not apply at this step. */
export function nextClaimStep(
  step: PrizeClaimStep,
  action: PrizeClaimAction["action"],
): PrizeClaimStep | null {
  if (action === "confirm_details") return step === "to_claim" ? "with_business" : null;
  return step === "with_business" ? "received" : null;
}

export function daysLeft(claimBy: Date | null, nowMs: number): number | null {
  if (claimBy === null) return null;
  return Math.max(0, Math.ceil((claimBy.getTime() - nowMs) / 86_400_000));
}
