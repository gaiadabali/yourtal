import * as z from "zod";

/**
 * docs/16 X1: every kind of reward a business can put in a campaign's basket.
 * `points` are GOD points (the platform's own, B5); the rest are the
 * owner's 2026-12-05 list. One closed enum, so a ninth kind is a decision.
 */
export const REWARD_KINDS = [
  "points",
  "cash",
  "business_points",
  "voucher",
  "freebie",
  "prize",
  "competition_entry",
  "instant_gift",
] as const;
export const rewardKindSchema = z.enum(REWARD_KINDS);
export type RewardKind = z.infer<typeof rewardKindSchema>;

/** Kinds stored as a non-cash basket line: points stay in `campaign.reward_config`, cash in the pool. */
export const BASKET_LINE_KINDS = [
  "business_points",
  "voucher",
  "freebie",
  "prize",
  "competition_entry",
  "instant_gift",
] as const;
export const basketLineKindSchema = z.enum(BASKET_LINE_KINDS);
export type BasketLineKind = z.infer<typeof basketLineKindSchema>;

/** Kinds held as a `reward.holding` row. Vouchers stay in the voucher service. */
export const HOLDING_KINDS = [
  "business_points",
  "freebie",
  "prize",
  "competition_entry",
  "instant_gift",
] as const;
export const holdingKindSchema = z.enum(HOLDING_KINDS);
export type HoldingKind = z.infer<typeof holdingKindSchema>;

/** What a reward is, who pays for it, when it lapses and how a member uses it (docs/16 X1). */
export const rewardInstrumentSchema = z.object({
  kind: rewardKindSchema,
  unit: z.enum(["points", "minor_units", "voucher", "item", "entry"]),
  fundedBy: z.enum([
    "points_allocation",
    "cash_deposit",
    "business_programme",
    "voucher_stock",
    "business_stock",
    "none",
  ]),
  expiry: z.enum([
    "never_by_default",
    "holdback_only",
    "programme_rule",
    "voucher_expiry",
    "line_days",
    "at_draw",
  ]),
  redeemPath: z.enum([
    "store",
    "not_redeemable",
    "business_programme",
    "counter_code",
    "business_fulfils",
    "draw",
  ]),
  /** Where a member's balance of it lives. */
  store: z.enum(["ledger", "cash_sim", "voucher_service", "holding"]),
});
export type RewardInstrument = z.infer<typeof rewardInstrumentSchema>;

/**
 * The taxonomy as data. `cash` is spent at a partner outlet's counter with a
 * one-time code (docs/16 AA4), so its path is `counter_code`. Cash-out is a demo
 * payout through the payment simulation (WP1-T6, OD-4), not a redemption path:
 * real cash-out waits on licensing (docs/24 AU-2 / ID-1 / ID-2).
 */
export const REWARD_INSTRUMENTS: Readonly<Record<RewardKind, RewardInstrument>> = {
  points: {
    kind: "points",
    unit: "points",
    fundedBy: "points_allocation",
    expiry: "never_by_default",
    redeemPath: "store",
    store: "ledger",
  },
  cash: {
    kind: "cash",
    unit: "minor_units",
    fundedBy: "cash_deposit",
    expiry: "holdback_only",
    redeemPath: "counter_code",
    store: "cash_sim",
  },
  business_points: {
    kind: "business_points",
    unit: "points",
    fundedBy: "business_programme",
    expiry: "programme_rule",
    redeemPath: "business_programme",
    store: "holding",
  },
  voucher: {
    kind: "voucher",
    unit: "voucher",
    fundedBy: "voucher_stock",
    expiry: "voucher_expiry",
    redeemPath: "counter_code",
    store: "voucher_service",
  },
  freebie: {
    kind: "freebie",
    unit: "item",
    fundedBy: "business_stock",
    expiry: "line_days",
    redeemPath: "counter_code",
    store: "holding",
  },
  prize: {
    kind: "prize",
    unit: "item",
    fundedBy: "business_stock",
    expiry: "line_days",
    redeemPath: "business_fulfils",
    store: "holding",
  },
  competition_entry: {
    kind: "competition_entry",
    unit: "entry",
    fundedBy: "none",
    expiry: "at_draw",
    redeemPath: "draw",
    store: "holding",
  },
  instant_gift: {
    kind: "instant_gift",
    unit: "item",
    fundedBy: "business_stock",
    expiry: "line_days",
    redeemPath: "counter_code",
    store: "holding",
  },
};
