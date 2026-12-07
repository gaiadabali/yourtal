import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { regionSchema } from "../region/region";

/**
 * docs/16 AB: the tender. A member posts something they are about to buy; businesses that run a
 * counter bid; the member sees each offer with the bidder's business name only, accepts one, and
 * that offer becomes a SIMULATED voucher at the bid price in their wallet. Open 3 days by default
 * (owner, 2026-12-07). Commission is recorded and 0. Adults only. Members are never named to a
 * bidder: a business sees the purchase, never who posted it.
 */

export const TENDER_DEFAULT_OPEN_DAYS = 3;
export const TENDER_MAX_OPEN_DAYS = 14;
/** Anti-abuse, per member: open tenders at once, and posts in any rolling 24 hours. */
export const TENDER_MAX_OPEN_PER_MEMBER = 5;
export const TENDER_MAX_POSTS_PER_DAY = 10;
/** Anti-abuse, per business: bids in any rolling 24 hours. */
export const TENDER_MAX_BIDS_PER_BUSINESS_PER_DAY = 50;

export const TENDER_CATEGORIES = [
  "food_drink",
  "health_beauty",
  "fashion",
  "sport_outdoors",
  "home_garden",
  "electronics",
  "travel",
  "services",
  "other",
] as const;
export const tenderCategorySchema = z.enum(TENDER_CATEGORIES);
export type TenderCategory = z.infer<typeof tenderCategorySchema>;

export const tenderStateSchema = z.enum(["open", "accepted", "expired", "withdrawn"]);
export type TenderState = z.infer<typeof tenderStateSchema>;
export const bidStateSchema = z.enum(["active", "won", "lost", "withdrawn", "expired"]);
export type BidState = z.infer<typeof bidStateSchema>;

export const postTenderSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    category: tenderCategorySchema,
    budgetMinMinor: z.number().int().positive(),
    budgetMaxMinor: z.number().int().positive(),
    district: z.string().trim().min(1).max(80).optional(),
    closesInDays: z
      .number()
      .int()
      .min(1)
      .max(TENDER_MAX_OPEN_DAYS)
      .default(TENDER_DEFAULT_OPEN_DAYS),
  })
  .refine((t) => t.budgetMaxMinor >= t.budgetMinMinor, {
    message: "the top of the budget cannot be below the bottom",
    path: ["budgetMaxMinor"],
  });
export type PostTender = z.infer<typeof postTenderSchema>;

/** One offer as the member sees it: the business name and the offer, nothing else. */
export const tenderOfferSchema = z.object({
  bidId: z.uuid(),
  businessName: z.string(),
  priceMinor: minorUnitsSchema,
  note: z.string(),
  validUntil: z.iso.datetime(),
  state: bidStateSchema,
});
export type TenderOffer = z.infer<typeof tenderOfferSchema>;

/** The simulated voucher an accepted offer becomes. No payment moves. */
export const tenderAwardSchema = z.object({
  awardId: z.uuid(),
  title: z.string(),
  businessName: z.string(),
  currency: currencySchema,
  faceValueMinor: minorUnitsSchema,
  code: z.string(),
  state: z.enum(["ready", "used", "expired"]),
  simulated: z.literal(true),
  expiresAt: z.iso.datetime(),
});
export type TenderAward = z.infer<typeof tenderAwardSchema>;

export const memberTenderSchema = z.object({
  tenderId: z.uuid(),
  region: regionSchema,
  title: z.string(),
  category: tenderCategorySchema,
  currency: currencySchema,
  budgetMinMinor: minorUnitsSchema,
  budgetMaxMinor: minorUnitsSchema,
  district: z.string().nullable(),
  closesAt: z.iso.datetime(),
  state: tenderStateSchema,
  createdAt: z.iso.datetime(),
  /** Lowest price first. */
  offers: z.array(tenderOfferSchema),
  award: tenderAwardSchema.nullable(),
});
export type MemberTender = z.infer<typeof memberTenderSchema>;

export const memberTenderListSchema = z.object({ tenders: z.array(memberTenderSchema) });
export type MemberTenderList = z.infer<typeof memberTenderListSchema>;

export const tenderAwardListSchema = z.object({ awards: z.array(tenderAwardSchema) });
export type TenderAwardList = z.infer<typeof tenderAwardListSchema>;

export const acceptOfferSchema = z.object({ bidId: z.uuid() });
export type AcceptOffer = z.infer<typeof acceptOfferSchema>;

/** An open tender as a bidding business sees it: the purchase, never who posted it. */
export const openTenderSchema = z.object({
  tenderId: z.uuid(),
  title: z.string(),
  category: tenderCategorySchema,
  currency: currencySchema,
  budgetMinMinor: minorUnitsSchema,
  budgetMaxMinor: minorUnitsSchema,
  district: z.string().nullable(),
  closesAt: z.iso.datetime(),
  offerCount: z.number().int().min(0),
  /** This business's own offer on it, if any. */
  myBid: z
    .object({
      bidId: z.uuid(),
      priceMinor: minorUnitsSchema,
      note: z.string(),
      validUntil: z.iso.datetime(),
      state: bidStateSchema,
      commissionMinor: minorUnitsSchema,
    })
    .nullable(),
  /** False once closed, accepted or expired. */
  open: z.boolean(),
});
export type OpenTender = z.infer<typeof openTenderSchema>;

export const openTenderListSchema = z.object({ tenders: z.array(openTenderSchema) });
export type OpenTenderList = z.infer<typeof openTenderListSchema>;

export const placeTenderBidSchema = z.object({
  priceMinor: z.number().int().positive(),
  note: z.string().trim().max(280).default(""),
  validDays: z.number().int().min(1).max(90).default(14),
});
export type PlaceTenderBid = z.infer<typeof placeTenderBidSchema>;

export const TENDER_ERROR_CODES = [
  "tender_not_found",
  "tender_closed",
  "tender_limit_reached",
  "tender_bid_exists",
  "tender_bid_not_found",
  "tender_bid_expired",
  "tender_not_a_counter_business",
  "tender_own_offer_only",
] as const;
export type TenderErrorCode = (typeof TENDER_ERROR_CODES)[number];
