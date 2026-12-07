import * as z from "zod";
import { minorUnitsSchema, pointsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { regionSchema } from "../region/region";

/**
 * docs/16 AA: the discount library. A member types what they are about to buy ("running shoes")
 * and gets the coupons that fit, ranked by relevance, then their area, then the points price.
 * Each result shows its worth first (face value), then its price in points. Postgres full text
 * and trigram similarity only: no external AI.
 */
export const LIBRARY_SEARCH_MAX = 30;

export const librarySearchQuerySchema = z.object({
  q: z.string().trim().min(2).max(120),
  /** The member's area; a match here ranks a coupon higher, it never hides others. */
  district: z.string().trim().min(1).max(80).optional(),
  limit: z.coerce.number().int().min(1).max(LIBRARY_SEARCH_MAX).default(20),
});
export type LibrarySearchQuery = z.infer<typeof librarySearchQuerySchema>;

export const libraryMatchSchema = z.object({
  listingId: z.uuid(),
  title: z.string(),
  merchantName: z.string(),
  category: z.string(),
  imageUrl: z.string().nullable(),
  currency: currencySchema,
  /** What it is worth: shown first. */
  faceValueMinor: minorUnitsSchema,
  pricePoints: pointsSchema,
  /** Whether one of its outlets is in the district asked for. */
  inYourArea: z.boolean(),
  /** 0..1: how closely the coupon matches the words typed. */
  relevance: z.number().min(0).max(1),
  /** Which signal matched: words in the text, a close spelling, or the category. */
  matchedBy: z.enum(["words", "spelling", "category"]),
});
export type LibraryMatch = z.infer<typeof libraryMatchSchema>;

export const librarySearchResultSchema = z.object({
  region: regionSchema,
  query: z.string(),
  matches: z.array(libraryMatchSchema),
});
export type LibrarySearchResult = z.infer<typeof librarySearchResultSchema>;

/** Final order: relevance band first (rounded to a tenth), then in-area, then cheaper in points. */
export function rankLibraryMatches<
  T extends {
    readonly relevance: number;
    readonly inYourArea: boolean;
    readonly pricePoints: number;
    readonly faceValueMinor: number;
  },
>(matches: readonly T[]): T[] {
  const band = (m: T): number => Math.round(m.relevance * 10);
  return [...matches].sort(
    (a, b) =>
      band(b) - band(a) ||
      Number(b.inYourArea) - Number(a.inYourArea) ||
      a.pricePoints - b.pricePoints ||
      b.faceValueMinor - a.faceValueMinor,
  );
}
