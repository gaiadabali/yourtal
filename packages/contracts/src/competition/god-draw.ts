import * as z from "zod";
import {
  competitionJurisdictionSchema,
  memberCompetitionSchema,
  studioCompetitionSchema,
} from "./competition";

/**
 * WP5-T3 (OD-9, owner 2026-12-09): GOD's own draw, one per state, run from the staff console.
 * A demo: it runs as `staging_simulation` until GOD's house business has a recorded permit, and
 * no prize is funded or sent (who pays for prizes is still open). Members are entered on their
 * first rewarded completion in a draw's period, in their own state's draw; a business still runs
 * its own draw (owner rule 2026-12-07). Behind GOD_DRAW, off by default.
 */

/** A competition as GOD's staff console lists it: whose it is, and who runs it. */
export const staffCompetitionSchema = studioCompetitionSchema.extend({
  businessId: z.uuid(),
  businessName: z.string(),
});
export type StaffCompetition = z.infer<typeof staffCompetitionSchema>;

export const staffCompetitionListSchema = z.object({
  competitions: z.array(staffCompetitionSchema),
  /** Whether GOD's draw is switched on here; the console offers its actions only then. */
  godDraw: z.object({ enabled: z.boolean() }),
});
export type StaffCompetitionList = z.infer<typeof staffCompetitionListSchema>;

/**
 * Where a member stands with GOD's draw right now.
 * - `off`: GOD's draw is switched off; show nothing.
 * - `no_draw`: no GOD draw is open in the member's state (or region).
 * - `needs_area`: the member has not set their area, so no state draw can take them.
 * - `area_unclear`: their postcode spans more than one state, so no state draw can take them.
 * - `not_entered`: their state's draw is open and their next rewarded completion enters them.
 * - `entered`: they are in it.
 */
export const GOD_DRAW_STATUSES = [
  "off",
  "no_draw",
  "needs_area",
  "area_unclear",
  "not_entered",
  "entered",
] as const;
export const godDrawStatusSchema = z.enum(GOD_DRAW_STATUSES);
export type GodDrawStatus = z.infer<typeof godDrawStatusSchema>;

export const memberGodDrawSchema = z.object({
  status: godDrawStatusSchema,
  /** The state (or ID) the member's entry goes to, when known. */
  jurisdiction: competitionJurisdictionSchema.nullable(),
  /** The member's state draw, when one is open or they are in one. */
  competition: memberCompetitionSchema.nullable(),
  /** True while the draw runs without a permit; members see the Demo badge. */
  simulated: z.boolean(),
});
export type MemberGodDraw = z.infer<typeof memberGodDrawSchema>;
