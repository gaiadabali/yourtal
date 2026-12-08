import * as z from "zod";
import { regionSchema } from "../region/region";

/**
 * The account's own profile — `GET /api/me` (1.4.d), backed by
 * `identity.user_profile` (1.4.a). This is the PUBLIC shape a caller sees
 * about themselves: `trust_tier` is deliberately absent (F12: "the tier is
 * never shown to users"), and so is `parent_consent_status`.
 */

/** Independent of `region` (1.4.a) — a display-language choice, not a jurisdiction. */
export const displayLocaleSchema = z.enum(["en-AU", "id-ID"]);
export type DisplayLocale = z.infer<typeof displayLocaleSchema>;

/**
 * Every account is an adult (18+). Kept on the wire so older clients and
 * partner apps that read it keep working; it has exactly one value.
 */
export const ageBandSchema = z.enum(["adult"]);
export type AgeBand = z.infer<typeof ageBandSchema>;

export const userProfileSchema = z.object({
  userId: z.string().min(1),
  region: regionSchema,
  displayLocale: displayLocaleSchema,
  displayName: z.string().min(1).max(120),
  ageBand: ageBandSchema,
  /** The browser's IANA zone captured at signup (e.g. "Australia/Sydney"). */
  timezone: z.string().min(1),
});
export type UserProfile = z.infer<typeof userProfileSchema>;
