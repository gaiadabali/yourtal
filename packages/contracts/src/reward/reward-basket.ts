import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { REGION_CONFIG, regionSchema, type Region } from "../region/region";
import type { Currency } from "../money/currency";
import { basketLineKindSchema, type BasketLineKind } from "./reward-instrument";
import { handoverMethodsSchema, isCounterOnly } from "./handover-method";

/**
 * A campaign's reward basket (docs/16 X2): the points terms it already has
 * (`PUT .../reward`, unchanged), plus one cash pool and up to ten non-cash
 * lines. Cash is a simulation (X5): no payment moves, in or out.
 */
export const MAX_BASKET_LINES = 10;
export const MAX_LINE_UNITS = 1_000_000;

/** The kinds whose handover a business may choose (OD-12: freebies exist only inside campaigns). */
export const HANDOVER_LINE_KINDS: readonly BasketLineKind[] = ["freebie", "instant_gift", "prize"];

/** 1-24 characters, as the database allows. */
export const pointsLabelSchema = z.string().trim().min(1).max(24);

const thresholdSchema = z.number().int().min(0).max(10).nullable();

/** One non-cash line. `thresholdCorrect` null: any completed view earns it. */
export const basketLineInputSchema = z
  .object({
    lineNo: z.number().int().min(1).max(20),
    kind: basketLineKindSchema,
    title: z.string().trim().min(1).max(80),
    unitsPerViewer: z.number().int().min(1).max(100_000),
    thresholdCorrect: thresholdSchema,
    /** The most this line ever issues; null runs until the campaign ends. */
    maxUnits: z.number().int().min(1).max(MAX_LINE_UNITS).nullable(),
    /** A voucher line names the listing whose minted stock funds it; no other kind does. */
    listingId: z.uuid().nullable(),
    /**
     * A competition-entry line names the open competition of the same business and region it
     * enters (WP5); no other kind does. Omitted means none.
     */
    competitionId: z.uuid().nullable().default(null),
    /** Days a member has to use or claim it; null: no end date. */
    validDays: z.number().int().min(1).max(365).nullable(),
    /** How members receive it; only freebie, gift and prize lines may go beyond the counter. */
    handoverMethods: handoverMethodsSchema.default(["counter"]),
    /** The label a loyalty-points line shows next to the balance (WP3-T7); other kinds none. */
    pointsLabel: pointsLabelSchema.nullable().default(null),
  })
  .refine((line) => (line.kind === "voucher") === (line.listingId !== null), {
    message: "A voucher line names a listing, and only a voucher line does.",
    path: ["listingId"],
  })
  .refine((line) => (line.kind === "competition_entry") === (line.competitionId !== null), {
    message:
      "A competition-entry line names a competition, and only a competition-entry line does.",
    path: ["competitionId"],
  })
  // One entry per member per competition: a larger count would promise what the draw cannot give.
  .refine((line) => line.kind !== "competition_entry" || line.unitsPerViewer === 1, {
    message: "A competition-entry line gives one entry per member.",
    path: ["unitsPerViewer"],
  })
  // Posting or emailing makes no sense for points, vouchers or entries: those are the counter only.
  .refine(
    (line) => HANDOVER_LINE_KINDS.includes(line.kind) || isCounterOnly(line.handoverMethods),
    {
      message: "Only a freebie, instant gift or prize line can be posted or emailed.",
      path: ["handoverMethods"],
    },
  )
  .refine((line) => line.kind === "business_points" || line.pointsLabel === null, {
    message: "Only a points line has a points label.",
    path: ["pointsLabel"],
  });
export type BasketLineInput = z.infer<typeof basketLineInputSchema>;

/** The simulated cash pool: a deposit paid out first come, first served, per viewer. */
export const basketCashInputSchema = z
  .object({
    currency: currencySchema,
    depositMinor: minorUnitsSchema,
    perViewerMinor: minorUnitsSchema,
    thresholdCorrect: thresholdSchema,
  })
  .refine((cash) => cash.perViewerMinor > 0 && cash.perViewerMinor <= cash.depositMinor, {
    message: "The amount per viewer is above zero and no more than the deposit.",
    path: ["perViewerMinor"],
  });
export type BasketCashInput = z.infer<typeof basketCashInputSchema>;

/** `PUT /api/:tenantId/studio/campaigns/:campaignId/basket`: a full replacement. */
export const setRewardBasketSchema = z
  .object({
    cash: basketCashInputSchema.nullable(),
    lines: z.array(basketLineInputSchema).max(MAX_BASKET_LINES),
  })
  .refine((basket) => new Set(basket.lines.map((l) => l.lineNo)).size === basket.lines.length, {
    message: "Each line number is used once.",
    path: ["lines"],
  });
export type SetRewardBasket = z.infer<typeof setRewardBasketSchema>;

export const basketCashViewSchema = z.object({
  currency: currencySchema,
  depositMinor: minorUnitsSchema,
  perViewerMinor: minorUnitsSchema,
  thresholdCorrect: thresholdSchema,
  paidMinor: minorUnitsSchema,
  refundedMinor: minorUnitsSchema,
  /** What goes back to the business if the campaign ended now: deposit − paid − refunded. */
  refundableMinor: minorUnitsSchema,
  /** Always true: no real deposit or payout exists (docs/16 X5). */
  simulated: z.literal(true),
});
export type BasketCashView = z.infer<typeof basketCashViewSchema>;

export const basketLineViewSchema = z.object({
  lineNo: z.number().int().min(1).max(20),
  kind: basketLineKindSchema,
  title: z.string(),
  unitsPerViewer: z.number().int().min(1),
  thresholdCorrect: thresholdSchema,
  maxUnits: z.number().int().min(1).nullable(),
  listingId: z.uuid().nullable(),
  competitionId: z.uuid().nullable(),
  validDays: z.number().int().min(1).nullable(),
  issuedUnits: z.number().int().min(0),
  handoverMethods: handoverMethodsSchema,
  pointsLabel: pointsLabelSchema.nullable(),
});
export type BasketLineView = z.infer<typeof basketLineViewSchema>;

/** `GET`/`PUT .../basket`'s answer. */
export const rewardBasketSchema = z.object({
  campaignId: z.uuid(),
  region: regionSchema,
  /** Whether this deployment runs the cash simulation; false hides every cash field. */
  cashAvailable: z.boolean(),
  /** Whether this deployment lets members receive by post or email; false hides the pickers. */
  handoversAvailable: z.boolean(),
  cash: basketCashViewSchema.nullable(),
  lines: z.array(basketLineViewSchema),
});
export type RewardBasket = z.infer<typeof rewardBasketSchema>;

/** The one currency a region's cash may be in (F2: nothing crosses). */
export function basketCurrencyFor(region: Region): Currency {
  return REGION_CONFIG[region].currency;
}

/** deposit − paid − refunded, never below zero (the database refuses the rest). */
export function cashRefundableMinor(pool: {
  readonly depositMinor: number;
  readonly paidMinor: number;
  readonly refundedMinor: number;
}): number {
  return Math.max(0, pool.depositMinor - pool.paidMinor - pool.refundedMinor);
}

/** How many more viewers the pool can pay in full. */
export function cashViewersLeft(pool: {
  readonly depositMinor: number;
  readonly paidMinor: number;
  readonly refundedMinor: number;
  readonly perViewerMinor: number;
}): number {
  if (pool.perViewerMinor <= 0) return 0;
  return Math.floor(cashRefundableMinor(pool) / pool.perViewerMinor);
}
