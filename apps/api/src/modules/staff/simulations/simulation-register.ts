import type {
  SimulationLeg,
  SimulationMode,
  StaffSimulations,
} from "@yourtal/contracts/staff/simulations";
import { resolveDriverMode, type Environment } from "@yourtal/drivers/driver-mode";

/** `true`/`false` flags as `on`/`off`; anything else is `invalid`, never echoed. */
function flag(env: Environment, name: string): SimulationMode {
  const value = env[name]?.trim();
  if (value === undefined || value === "" || value === "false") return "off";
  return value === "true" ? "on" : "invalid";
}

/** A value from a fixed set of words, or its default when unset; anything else is `invalid`. */
function word<const T extends SimulationMode>(
  env: Environment,
  name: string,
  allowed: readonly T[],
  fallback: T,
): T | "invalid" {
  const value = env[name]?.trim();
  if (value === undefined || value === "") return fallback;
  return (allowed as readonly string[]).includes(value) ? (value as T) : "invalid";
}

function emailMode(env: Environment): SimulationMode {
  const mode = resolveDriverMode("email", env);
  return mode.isOk() ? mode.value : "invalid";
}

/**
 * The simulation register (plan section 2.3) from the process environment. Reads only the
 * switches it names and maps each to a fixed word, so the response can never carry a key,
 * secret, token or address. Production refuses every simulated switch at boot, so there
 * this reads all off.
 */
export function simulationRegister(env: Environment): StaffSimulations {
  const appEnv =
    env["APP_ENV"] === "production" || env["APP_ENV"] === "staging" ? env["APP_ENV"] : "dev";
  const cash = flag(env, "REWARD_CASH_SIM_ENABLED");
  const cashOn = cash === "on" && appEnv !== "production";
  const contacts = word(
    env,
    "AVATAR_CONTACTS_DRIVER",
    ["off", "simulated"],
    appEnv === "production" ? "off" : "simulated",
  );
  const draws = flag(env, "COMPETITIONS_STAGING_MODE");
  const godDraw = flag(env, "GOD_DRAW");
  const paysim = flag(env, "PAYSIM_ENABLED");
  const partnerOutlets = flag(env, "PARTNER_OUTLETS");
  const email = emailMode(env);
  const loyalty = word(env, "LOYALTY_PARTNER_DRIVER", ["record_only", "simulated"], "record_only");
  const legs: SimulationLeg[] = [
    {
      id: "wallet_cash",
      switchName: "REWARD_CASH_SIM_ENABLED",
      mode: cash,
      simulated: cashOn,
      realNeeds: ["legal_position", "cash_ledger_project"],
    },
    {
      id: "cash_out_payout",
      switchName: "REWARD_CASH_OUT_RAIL",
      mode: word(env, "REWARD_CASH_OUT_RAIL", ["book", "payout"], "book"),
      simulated: cashOn,
      realNeeds: [
        "legal_position",
        "cash_ledger_project",
        "stripe_live_key",
        "stripe_reward_payouts",
      ],
    },
    {
      id: "business_deposit",
      switchName: "REWARD_CASH_SIM_ENABLED",
      mode: "book",
      simulated: cashOn,
      realNeeds: ["stripe_live_key", "cash_ledger_project"],
    },
    {
      // WP2: uplift paid from the campaign budget on the book, and settlements sent to the outlet's
      // business through the payout driver (paysim on staging). Demo cash only exists while that runs.
      id: "partner_outlets",
      switchName: "PARTNER_OUTLETS",
      mode: partnerOutlets,
      simulated: partnerOutlets === "on" && cashOn,
      realNeeds: ["stripe_live_key", "cash_ledger_project"],
    },
    {
      id: "payment_simulation",
      switchName: "PAYSIM_ENABLED",
      mode: paysim,
      simulated: paysim === "on",
      realNeeds: ["stripe_live_key"],
    },
    {
      id: "avatar_contacts",
      switchName: "AVATAR_CONTACTS_DRIVER",
      mode: contacts,
      simulated: contacts === "simulated",
      realNeeds: ["phone_vendor", "po_box_vendor", "payer"],
    },
    {
      id: "avatar_email",
      switchName: "EMAIL_DRIVER",
      mode: email,
      simulated: email === "simulated",
      realNeeds: ["spambank_mail_live"],
    },
    {
      id: "competition_draws",
      switchName: "COMPETITIONS_STAGING_MODE",
      mode: draws,
      simulated: draws === "on",
      realNeeds: ["permits"],
    },
    {
      id: "loyalty_credit",
      switchName: "LOYALTY_PARTNER_DRIVER",
      mode: loyalty,
      simulated: loyalty === "simulated" && appEnv !== "production",
      realNeeds: ["loyalty_signed_event", "loyalty_ack_endpoint", "loyalty_business_agreement"],
    },
    {
      // WP5-T3: without GOD's own permits its draw runs only as the staging demo.
      id: "god_draw",
      switchName: "GOD_DRAW",
      mode: godDraw,
      simulated: godDraw === "on" && draws === "on" && appEnv !== "production",
      realNeeds: ["god_permits", "prize_funding"],
    },
  ];
  return { appEnv, legs };
}
