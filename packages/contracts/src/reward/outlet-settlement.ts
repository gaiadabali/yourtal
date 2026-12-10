import * as z from "zod";
import { minorUnitsSchema } from "../money/money";
import { currencySchema } from "../money/money-value";

/**
 * What a partner outlet's business is owed for a week of member spends (WP2-T5, AA4): the
 * members' cash plus the uplift the campaign budgets paid. A weekly job closes each period into
 * one settlement per outlet; finance approves it in Staff; the transfer goes through the
 * disbursement driver to the business's connected account (paysim on staging). Demo money: a
 * settlement never touches `ledger.statement`.
 */
export const OUTLET_SETTLEMENT_STATES = [
  "open",
  "approved",
  "paid",
  "failed",
  "account_needed",
] as const;
export const outletSettlementStateSchema = z.enum(OUTLET_SETTLEMENT_STATES);
export type OutletSettlementState = z.infer<typeof outletSettlementStateSchema>;

/** A list never returns more than this many settlements, newest period first. */
export const OUTLET_SETTLEMENT_LIMIT = 100;

export const outletSettlementSchema = z.object({
  settlementId: z.uuid(),
  outletId: z.uuid(),
  outletName: z.string(),
  currency: currencySchema,
  periodStart: z.iso.datetime(),
  periodEnd: z.iso.datetime(),
  /** The members' cash spent at the outlet in the period. */
  spendMinor: minorUnitsSchema,
  /** The uplift paid from campaign budgets on those spends. */
  upliftMinor: minorUnitsSchema,
  /** spend + uplift: what the business is paid. */
  totalMinor: minorUnitsSchema,
  state: outletSettlementStateSchema,
  /** The disbursement driver's reference once paid; null before. */
  transferRef: z.string().nullable(),
  approvedAt: z.iso.datetime().nullable(),
  paidAt: z.iso.datetime().nullable(),
  /** Why a transfer failed, in the driver's words, trimmed; null otherwise. */
  failureReason: z.string().nullable(),
});
export type OutletSettlement = z.infer<typeof outletSettlementSchema>;

/** `GET /api/:tenantId/studio/outlet-settlements`: the business's own settlements. */
export const studioOutletSettlementsSchema = z.object({
  /** False while PARTNER_OUTLETS is off; the section then shows nothing. */
  available: z.boolean(),
  /** True when a settlement waits for payout details ("Add payout details"). */
  accountNeeded: z.boolean(),
  settlements: z.array(outletSettlementSchema),
});
export type StudioOutletSettlements = z.infer<typeof studioOutletSettlementsSchema>;

/** `GET /api/staff/outlet-settlements?state=`: finance's queue across businesses. */
export const staffOutletSettlementQuerySchema = z.object({
  state: outletSettlementStateSchema.optional(),
});
export type StaffOutletSettlementQuery = z.infer<typeof staffOutletSettlementQuerySchema>;

export const staffOutletSettlementSchema = outletSettlementSchema.extend({
  businessId: z.uuid(),
});
export type StaffOutletSettlement = z.infer<typeof staffOutletSettlementSchema>;

export const staffOutletSettlementListSchema = z.object({
  available: z.boolean(),
  settlements: z.array(staffOutletSettlementSchema),
});
export type StaffOutletSettlementList = z.infer<typeof staffOutletSettlementListSchema>;
