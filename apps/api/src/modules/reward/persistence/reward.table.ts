import { bigint, boolean, integer, pgSchema, text, timestamp, uuid } from "drizzle-orm/pg-core";

/**
 * Drizzle's view of `20261205100000_reward_basket_wallet.sql` (docs/16 X).
 * The migration is the source of truth; this file reads it.
 */
export const rewardPgSchema = pgSchema("reward");

export const campaignBaskets = rewardPgSchema.table("campaign_basket", {
  campaignId: uuid("campaign_id").primaryKey(),
  region: text("region").notNull(),
  cashCurrency: text("cash_currency"),
  cashDepositMinor: bigint("cash_deposit_minor", { mode: "number" }).notNull(),
  cashPerViewerMinor: bigint("cash_per_viewer_minor", { mode: "number" }).notNull(),
  cashThresholdCorrect: integer("cash_threshold_correct"),
  cashPaidMinor: bigint("cash_paid_minor", { mode: "number" }).notNull(),
  cashRefundedMinor: bigint("cash_refunded_minor", { mode: "number" }).notNull(),
  cashSimulated: boolean("cash_simulated").notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull(),
});

export const basketLines = rewardPgSchema.table("basket_line", {
  campaignId: uuid("campaign_id").notNull(),
  lineNo: integer("line_no").notNull(),
  region: text("region").notNull(),
  kind: text("kind").notNull(),
  title: text("title").notNull(),
  unitsPerViewer: integer("units_per_viewer").notNull(),
  thresholdCorrect: integer("threshold_correct"),
  maxUnits: bigint("max_units", { mode: "number" }),
  issuedUnits: bigint("issued_units", { mode: "number" }).notNull(),
  listingId: uuid("listing_id"),
  competitionId: uuid("competition_id"),
  validDays: integer("valid_days"),
  handoverMethods: text("handover_methods").array().notNull(),
  pointsLabel: text("points_label"),
});

export const holdings = rewardPgSchema.table("holding", {
  id: uuid("id").primaryKey(),
  userId: text("user_id").notNull(),
  region: text("region").notNull(),
  kind: text("kind").notNull(),
  campaignId: uuid("campaign_id"),
  lineNo: integer("line_no"),
  businessId: text("business_id").notNull(),
  title: text("title").notNull(),
  quantity: bigint("quantity", { mode: "number" }).notNull(),
  state: text("state").notNull(),
  earnedAt: timestamp("earned_at", { withTimezone: true }).notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }),
  externalRef: text("external_ref").notNull(),
});

export const cashSimEntries = rewardPgSchema.table("cash_sim_entry", {
  id: uuid("id").primaryKey(),
  userId: text("user_id").notNull(),
  region: text("region").notNull(),
  currency: text("currency").notNull(),
  amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  kind: text("kind").notNull(),
  campaignId: uuid("campaign_id"),
  externalRef: text("external_ref").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull(),
  availableAt: timestamp("available_at", { withTimezone: true }).notNull(),
});
