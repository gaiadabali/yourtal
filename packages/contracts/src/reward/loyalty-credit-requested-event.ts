import * as z from "zod";

/**
 * WP3-T7: the event a real loyalty partner would be sent when a member earns points in the
 * partner's scheme (plan section 2.3: a signed event over the `webhook` boundary, an
 * acknowledgement endpoint, an agreement with the business). It is DEFINED here for that later
 * live path and is not sent by anything yet: the demo ledger (`SimulatedPartnerLedger`) keeps the
 * balance in `reward.*` and publishes nothing.
 *
 * The payload names the member by `memberRef` only, the opaque number we issued (OD-8). It has no
 * field for a name, email, user id or the member's own loyalty number, and must never gain one.
 */
export const LOYALTY_CREDIT_REQUESTED_EVENT = "loyalty.credit_requested";

export const loyaltyCreditRequestedPayloadSchema = z.strictObject({
  businessId: z.string().min(1),
  /** The scheme's name: the basket line's title. */
  schemeName: z.string().min(1).max(80),
  /** Opaque, issued by us, e.g. `YT-7K2M9QX4RA`. */
  memberRef: z.string().regex(/^[A-Z0-9-]{8,32}$/),
  points: z.number().int().min(1),
  /** Our reference for this one credit (the holding it came from); the partner acknowledges it. */
  holdingRef: z.uuid(),
});
export type LoyaltyCreditRequestedPayload = z.infer<typeof loyaltyCreditRequestedPayloadSchema>;
