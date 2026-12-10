import { describe, expect, it } from "vitest";
import { staffSimulationsSchema } from "../staff/simulations";
import { outletSpendViewSchema, partnerOutletListSchema } from "./partner-outlet";
import { vaultPrizeSchema } from "./prize-vault";
import { tradeOfferViewSchema } from "./trade";
import { walletCashDetailSchema } from "./wallet-cash";

/** WP1-T2: every money read a member sees says whether it is demo, and the staff register leaks nothing. */
const cash = {
  currency: "AUD",
  availableMinor: 1_000,
  pendingMinor: 0,
  minCashOutMinor: 1_000,
  minTopUpMinor: 500,
  maxTopUpMinor: 50_000,
  topUpEnabled: false,
  requests: [],
  history: [],
};
const spend = {
  spendId: "00000000-0000-4000-8000-000000000c01",
  outletId: "00000000-0000-4000-8000-000000000c02",
  outletName: "Bean Corner",
  state: "issued",
  funding: { currency: "AUD", memberCashMinor: 5, businessUpliftMinor: 5, counterValueMinor: 10 },
  expiresAt: "2026-12-07T05:15:00.000Z",
  createdAt: "2026-12-07T05:00:00.000Z",
  capturedAt: null,
};
const offer = {
  offerId: "00000000-0000-4000-8000-000000000e01",
  direction: "sent",
  itemKind: "prize",
  itemTitle: "Hamper",
  counterpartAvatar: "Brave Otter",
  price: { currency: "AUD", amountMinor: 200 },
  state: "offered",
  createdAt: "2026-12-05T00:00:00.000Z",
  expiresAt: "2026-12-12T00:00:00.000Z",
  resolvedAt: null,
  swap: false,
  counter: null,
};
const prize = {
  holdingId: "00000000-0000-4000-8000-000000000f01",
  title: "Weekend away",
  step: "to_claim",
  state: "ready",
  earnedAt: "2026-12-01T00:00:00.000Z",
  claimBy: null,
  daysLeft: null,
};

describe("the simulated marker", () => {
  it.each([
    ["cash detail", walletCashDetailSchema, cash],
    ["outlet list", partnerOutletListSchema, { outlets: [] }],
    ["outlet spend", outletSpendViewSchema, spend],
    ["trade offer", tradeOfferViewSchema, offer],
    ["vault prize", vaultPrizeSchema, prize],
  ] as const)("is required on the %s", (_name, schema, value) => {
    expect(schema.safeParse(value).success).toBe(false);
    expect(schema.parse({ ...value, simulated: true })).toMatchObject({ simulated: true });
    expect(schema.parse({ ...value, simulated: false })).toMatchObject({ simulated: false });
  });
});

describe("the simulations register", () => {
  it("takes only fixed mode words and switch names", () => {
    const leg = {
      id: "wallet_cash",
      switchName: "REWARD_CASH_SIM_ENABLED",
      mode: "on",
      simulated: true,
      realNeeds: ["legal_position"],
    };
    expect(staffSimulationsSchema.safeParse({ appEnv: "staging", legs: [leg] }).success).toBe(true);
    for (const bad of [
      { ...leg, mode: "sk_test_123" },
      { ...leg, switchName: "http://x" },
      { ...leg, realNeeds: ["anything"] },
    ]) {
      expect(staffSimulationsSchema.safeParse({ appEnv: "staging", legs: [bad] }).success).toBe(
        false,
      );
    }
  });
});
