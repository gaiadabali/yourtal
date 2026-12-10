import { describe, expect, it } from "vitest";
import { staffSimulationsSchema } from "@yourtal/contracts/staff/simulations";
import { simulationRegister } from "./simulation-register";

const SECRETS = {
  STRIPE_SECRET_KEY: "sk_test_do-not-leak-1",
  STRIPE_WEBHOOK_SECRET: "whsec_do-not-leak-2",
  RESEND_API_KEY: "re_do-not-leak-3",
  STRIPE_API_BASE: "http://do-not-leak-4.example/api/paysim",
  DATABASE_URL: "postgres://user:do-not-leak-5@db/yourtal",
  SPAMBANK_TOKEN: "do-not-leak-6",
  YT_ASSISTANT_KEY: "do-not-leak-7",
};

describe("the simulation register", () => {
  it("reads staging's switches as fixed words", () => {
    const register = simulationRegister({
      APP_ENV: "staging",
      REWARD_CASH_SIM_ENABLED: "true",
      PAYSIM_ENABLED: "true",
      EMAIL_DRIVER: "simulated",
    });
    expect(staffSimulationsSchema.parse(register)).toEqual(register);
    const mode = Object.fromEntries(register.legs.map((leg) => [leg.id, leg.mode]));
    expect(mode).toEqual({
      wallet_cash: "on",
      cash_out_payout: "book",
      business_deposit: "book",
      partner_outlets: "off",
      payment_simulation: "on",
      avatar_contacts: "simulated",
      avatar_email: "simulated",
      competition_draws: "off",
      loyalty_credit: "record_only",
      god_draw: "off",
    });
    expect(register.legs.find((leg) => leg.id === "wallet_cash")?.simulated).toBe(true);
  });

  it("lists GOD's draw as simulated only while it runs on the staging switch", () => {
    const leg = (env: Record<string, string>) =>
      simulationRegister({ APP_ENV: "staging", ...env }).legs.find((l) => l.id === "god_draw");
    expect(leg({ GOD_DRAW: "true", COMPETITIONS_STAGING_MODE: "true" })).toMatchObject({
      mode: "on",
      simulated: true,
      realNeeds: ["god_permits", "prize_funding"],
    });
    expect(leg({ GOD_DRAW: "true" })?.simulated).toBe(false);
    expect(leg({})?.mode).toBe("off");
  });

  it("never carries the value of a key, secret, token or URL variable", () => {
    const env = {
      APP_ENV: "staging",
      REWARD_CASH_SIM_ENABLED: "true",
      ...SECRETS,
      // A switch set to something odd is reported as invalid, never echoed.
      REWARD_CASH_OUT_RAIL: "do-not-leak-8",
      AVATAR_CONTACTS_DRIVER: "do-not-leak-9",
      LOYALTY_PARTNER_DRIVER: "do-not-leak-10",
      EMAIL_DRIVER: "live",
    };
    const body = JSON.stringify(simulationRegister(env));
    for (const [name, value] of Object.entries(env)) {
      if (/_(KEY|SECRET|TOKEN|URL|BASE)$/.test(name) || value.includes("do-not-leak")) {
        expect(body, name).not.toContain(value);
      }
    }
    expect(body).not.toContain("do-not-leak");
  });

  it("lists business loyalty points: record only by default, simulated when the driver is", () => {
    const find = (env: Record<string, string>) =>
      simulationRegister(env).legs.find((leg) => leg.id === "loyalty_credit");
    expect(find({ APP_ENV: "staging" })).toMatchObject({
      switchName: "LOYALTY_PARTNER_DRIVER",
      mode: "record_only",
      simulated: false,
      realNeeds: ["loyalty_signed_event", "loyalty_ack_endpoint", "loyalty_business_agreement"],
    });
    expect(find({ APP_ENV: "staging", LOYALTY_PARTNER_DRIVER: "simulated" })).toMatchObject({
      mode: "simulated",
      simulated: true,
    });
    expect(find({ APP_ENV: "staging", LOYALTY_PARTNER_DRIVER: "nonsense" })?.mode).toBe("invalid");
    // Production refuses the switch at boot, so even a stray value reads as not simulated.
    expect(find({ APP_ENV: "production", LOYALTY_PARTNER_DRIVER: "simulated" })?.simulated).toBe(
      false,
    );
  });

  it("reads all off in production", () => {
    const register = simulationRegister({ APP_ENV: "production" });
    // Email is the real Spambank mailbox path, so it is not a demo leg either way.
    const demo = register.legs.filter((leg) => leg.id !== "avatar_email" && leg.simulated);
    expect(demo).toEqual([]);
    expect(register.legs.find((leg) => leg.id === "avatar_contacts")?.mode).toBe("off");
  });
});
