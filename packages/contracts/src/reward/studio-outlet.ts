import * as z from "zod";
import { MAX_UPLIFT_BPS } from "./partner-outlet";

/**
 * WP2-T2: a business's own partner outlets, managed in Studio. The business is the tenant in the
 * route and the region comes from the business (Australia only), never from the body. The district
 * is a postcode from the fixed area list (F116), picked by suburb in Studio. The uplift is a rate
 * in basis points on top of the cash a member spends there: 10 000 means AUD $1 is worth up to
 * AUD $2. What the business has left to fund uplifts is the campaign budget's job, not a field here.
 */
const studioOutletNameSchema = z.string().trim().min(1).max(80);
/** An Australian postcode, four digits; the API also checks it is in the area list. */
const studioOutletDistrictSchema = z.string().regex(/^[0-9]{4}$/);
const studioOutletUpliftBpsSchema = z.number().int().min(0).max(MAX_UPLIFT_BPS);

export const studioOutletSchema = z.object({
  outletId: z.uuid(),
  name: studioOutletNameSchema,
  /** A postcode from the area list; a seeded demo outlet may carry a place name instead. */
  district: z.string().min(1).max(80),
  upliftBps: studioOutletUpliftBpsSchema,
  active: z.boolean(),
  createdAt: z.iso.datetime(),
});
export type StudioOutlet = z.infer<typeof studioOutletSchema>;

/** `available` is false while PARTNER_OUTLETS is off: the list is then empty. */
export const studioOutletListSchema = z.object({
  available: z.boolean(),
  outlets: z.array(studioOutletSchema),
});
export type StudioOutletList = z.infer<typeof studioOutletListSchema>;

export const createStudioOutletSchema = z.object({
  name: studioOutletNameSchema,
  district: studioOutletDistrictSchema,
  upliftBps: studioOutletUpliftBpsSchema,
  active: z.boolean().default(true),
});
export type CreateStudioOutlet = z.infer<typeof createStudioOutletSchema>;

/** Any of the fields; a body with none changes nothing and answers the row as it is. */
export const updateStudioOutletSchema = z.object({
  name: studioOutletNameSchema.optional(),
  district: studioOutletDistrictSchema.optional(),
  upliftBps: studioOutletUpliftBpsSchema.optional(),
  active: z.boolean().optional(),
});
export type UpdateStudioOutlet = z.infer<typeof updateStudioOutletSchema>;
