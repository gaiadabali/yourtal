import * as z from "zod";

/**
 * Staff > Simulations (WP1-T2): every simulated money or vendor leg, the switch that runs it,
 * its current mode, and what going real needs. Modes are fixed words, never a variable's raw
 * value, so no key, secret, token or address can reach this response.
 */
export const SIMULATION_LEG_IDS = [
  "wallet_cash",
  "cash_out_payout",
  "business_deposit",
  "partner_outlets",
  "payment_simulation",
  "avatar_contacts",
  "avatar_email",
  "competition_draws",
  "loyalty_credit",
  "god_draw",
] as const;
const simulationLegIdSchema = z.enum(SIMULATION_LEG_IDS);
export type SimulationLegId = z.infer<typeof simulationLegIdSchema>;

/**
 * `on`/`off` for a flag, the driver words for a boundary, `book`/`payout` for a rail,
 * `record_only` for the loyalty driver that only records a reference.
 */
export const SIMULATION_MODES = [
  "on",
  "off",
  "simulated",
  "live",
  "book",
  "payout",
  "record_only",
  "invalid",
] as const;
const simulationModeSchema = z.enum(SIMULATION_MODES);
export type SimulationMode = z.infer<typeof simulationModeSchema>;

/** Catalogue keys (staff.simulations.needs.*) for what a leg needs before it can go real. */
export const SIMULATION_REAL_NEEDS = [
  "legal_position",
  "cash_ledger_project",
  "stripe_live_key",
  "stripe_reward_payouts",
  "permits",
  "phone_vendor",
  "po_box_vendor",
  "payer",
  "spambank_mail_live",
  "loyalty_signed_event",
  "loyalty_ack_endpoint",
  "loyalty_business_agreement",
  "god_permits",
  "prize_funding",
] as const;
const simulationRealNeedSchema = z.enum(SIMULATION_REAL_NEEDS);
export type SimulationRealNeed = z.infer<typeof simulationRealNeedSchema>;

const simulationLegSchema = z.object({
  id: simulationLegIdSchema,
  /** The environment variable that switches it, by name only. */
  switchName: z.string().regex(/^[A-Z][A-Z0-9_]*$/),
  mode: simulationModeSchema,
  /** True while members get demo money or demo contacts from this leg. */
  simulated: z.boolean(),
  realNeeds: z.array(simulationRealNeedSchema),
});
export type SimulationLeg = z.infer<typeof simulationLegSchema>;

export const staffSimulationsSchema = z.object({
  appEnv: z.enum(["dev", "staging", "production"]),
  legs: z.array(simulationLegSchema),
});
export type StaffSimulations = z.infer<typeof staffSimulationsSchema>;
