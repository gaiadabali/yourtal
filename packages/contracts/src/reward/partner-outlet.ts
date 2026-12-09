import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";
import { regionSchema } from "../region/region";

/**
 * "Each dollar is worth up to $2 at partner outlets" (docs/16 AA4). A partner
 * outlet is a business's shop that adds an uplift to cash a member spends
 * there, up to 100% (so $1 is worth up to $2). The uplift is funded by that
 * business from its own uplift budget (owner, 2026-12-07) and always shown as
 * its own funding line. The member's spend runs through the counter: the
 * member shows a one-time code, a paired counter device looks it up and
 * captures it, like a voucher.
 */
export const MAX_UPLIFT_BPS = 10_000;
/** How long a spend code stays valid at the counter. */
export const OUTLET_SPEND_TTL_MINUTES = 15;

export const partnerOutletSchema = z.object({
  outletId: z.uuid(),
  region: regionSchema,
  businessId: z.string().min(1),
  name: z.string().min(1).max(80),
  district: z.string().min(1).max(80),
  /** Basis points added on top of the cash spent; 10 000 doubles it. */
  upliftBps: z.number().int().min(0).max(MAX_UPLIFT_BPS),
  currency: currencySchema,
  /** What the business still has to fund uplifts with. */
  upliftBudgetLeftMinor: minorUnitsSchema,
});
export type PartnerOutlet = z.infer<typeof partnerOutletSchema>;

export const partnerOutletListSchema = z.object({
  outlets: z.array(partnerOutletSchema),
  /** True while spends are paid in demo cash (the cash simulation); members see a Demo badge. */
  simulated: z.boolean(),
});
export type PartnerOutletList = z.infer<typeof partnerOutletListSchema>;

/** The uplift for a spend: the outlet's rate, capped by what the business has left. */
export function upliftMinor(cashMinor: number, upliftBps: number, budgetLeftMinor: number): number {
  const rate = Math.min(Math.max(0, upliftBps), MAX_UPLIFT_BPS);
  const raw = Math.floor((cashMinor * rate) / MAX_UPLIFT_BPS);
  return Math.max(0, Math.min(raw, budgetLeftMinor));
}

export const createOutletSpendSchema = z.object({
  amountMinor: minorUnitsSchema.refine((n) => n > 0, "The amount is above zero."),
});
export type CreateOutletSpend = z.infer<typeof createOutletSpendSchema>;

export const outletSpendStateSchema = z.enum(["issued", "captured", "expired", "cancelled"]);
export type OutletSpendState = z.infer<typeof outletSpendStateSchema>;

/** The funding lines of one spend: the member's cash and the business's uplift, never merged. */
export const outletFundingSchema = z.object({
  currency: currencySchema,
  memberCashMinor: minorUnitsSchema,
  businessUpliftMinor: minorUnitsSchema,
  /** memberCash + businessUplift: what the counter takes off the bill. */
  counterValueMinor: minorUnitsSchema,
});
export type OutletFunding = z.infer<typeof outletFundingSchema>;

export const outletSpendViewSchema = z.object({
  spendId: z.uuid(),
  outletId: z.uuid(),
  outletName: z.string(),
  state: outletSpendStateSchema,
  funding: outletFundingSchema,
  /** Shown once, at creation, and never again. */
  code: z.string().optional(),
  expiresAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  capturedAt: z.iso.datetime().nullable(),
  /** The member's part is demo cash: no real money changes hands. */
  simulated: z.boolean(),
});
export type OutletSpendView = z.infer<typeof outletSpendViewSchema>;

/** `POST /api/counter/outlet-spends/lookup` and `/capture`: the code the member shows. */
export const counterOutletSpendSchema = z.object({ code: z.string().trim().min(6).max(32) });
export type CounterOutletSpend = z.infer<typeof counterOutletSpendSchema>;

export const counterOutletSpendResultSchema = z.object({
  spendId: z.uuid(),
  outletName: z.string(),
  state: outletSpendStateSchema,
  funding: outletFundingSchema,
});
export type CounterOutletSpendResult = z.infer<typeof counterOutletSpendResultSchema>;
