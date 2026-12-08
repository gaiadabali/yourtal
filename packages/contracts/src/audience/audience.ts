import * as z from "zod";

/**
 * Who a campaign or listing may reach (TASKS.md 1.1.c), the one definition
 * every area builds targeting against. Every account is 18+.
 *
 * - `all_ages` reaches every account.
 * - `adult` reaches every signed-in account (an account with no age band, a
 *   suspended legacy account, reaches only `all_ages`).
 * - `parents` reaches the same accounts, boosted for those that have declared
 *   the parent-of-young-children interest (`family-young-children`,
 *   `../interest/taxonomy.ts`) and given ad-targeting consent.
 *
 * Reach and boost are two different questions. Reach is a hard gate; boost is
 * a ranking preference among items a viewer can already see and grants no
 * new visibility.
 */
export const audienceSchema = z.enum(["all_ages", "adult", "parents"]);
export type Audience = z.infer<typeof audienceSchema>;

/** Computed from date of birth when an account is read, never stored. Only 18+ accounts exist. */
export type AgeBand = "adult";

export interface AudienceReachContext {
  readonly ageBand: AgeBand;
  /** Declared only, never derived from receipts (1.1.e, docs/20 §9). */
  readonly hasParentOfYoungChildrenInterest: boolean;
  readonly hasAdTargetingConsent: boolean;
}

/**
 * Whether an item carrying `audience` may be shown to this viewer at all.
 *
 * Adults see all_ages, adult and parents; the boost is `isBoostedForParents`
 * below, a ranking signal, not a second gate.
 */
export function reachesAudience(
  audience: Audience,
  // No ageBand (anonymous, or a legacy under-18 account) reaches only all_ages.
  context: { readonly ageBand: AgeBand | undefined },
): boolean {
  switch (audience) {
    case "all_ages":
      return true;
    case "adult":
    case "parents":
      return context.ageBand === "adult";
  }
}

/**
 * Every audience this viewer's `ageBand` reaches — 12.1.b's single source
 * for every LIST path (a per-resource Cerbos check cannot filter a list):
 * the campaign list, the store catalogue, feed and search all derive their
 * audience filter from this function rather than re-deriving the same
 * truth table, so there is exactly one place `reachesAudience`'s rule can
 * drift from what a list actually returns.
 *
 * `undefined` (anonymous, or a signed-in principal missing one — fail
 * closed) reaches only `all_ages`, same as `resolveCatalogueScope` decided
 * before this was pulled out into one place.
 */
export function reachableAudiences(ageBand: AgeBand | undefined): readonly Audience[] {
  return ageBand === undefined
    ? (["all_ages"] as const)
    : audienceSchema.options.filter((candidate) => reachesAudience(candidate, { ageBand }));
}

/**
 * Whether a `parents`-audience item should rank higher for this viewer.
 * Never widens reach — an adult with neither the interest nor consent still
 * sees `parents` content, just unboosted.
 */
export function isBoostedForParents(context: AudienceReachContext): boolean {
  return context.hasParentOfYoungChildrenInterest && context.hasAdTargetingConsent;
}
