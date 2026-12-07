import type { Pool, PoolClient } from "pg";
import type { BidState, TenderCategory, TenderState } from "@yourtal/contracts/tender/tender";

export type Region = "AU" | "ID";
export type Db = Pool | PoolClient;

export interface TenderRow {
  readonly id: string;
  readonly region: Region;
  readonly userId: string;
  readonly title: string;
  readonly category: TenderCategory;
  readonly currency: "AUD" | "IDR";
  readonly budgetMinMinor: number;
  readonly budgetMaxMinor: number;
  readonly district: string | null;
  readonly closesAt: Date;
  readonly state: TenderState;
  readonly acceptedBidId: string | null;
  readonly createdAt: Date;
}

export interface BidRow {
  readonly id: string;
  readonly tenderId: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly priceMinor: number;
  readonly note: string;
  readonly validUntil: Date;
  readonly commissionMinor: number;
  readonly state: BidState;
  readonly createdAt: Date;
}

export interface AwardRow {
  readonly id: string;
  readonly tenderId: string;
  readonly businessId: string;
  readonly businessName: string;
  readonly title: string;
  readonly currency: "AUD" | "IDR";
  readonly faceValueMinor: number;
  readonly code: string;
  readonly state: "ready" | "used" | "expired";
  readonly expiresAt: Date;
}

export interface RawTender {
  id: string;
  region: Region;
  user_id: string;
  title: string;
  category: TenderCategory;
  currency: "AUD" | "IDR";
  budget_min_minor: string;
  budget_max_minor: string;
  district: string | null;
  closes_at: Date;
  state: TenderState;
  accepted_bid_id: string | null;
  created_at: Date;
}

export const toTender = (r: RawTender): TenderRow => ({
  id: r.id,
  region: r.region,
  userId: r.user_id,
  title: r.title,
  category: r.category,
  currency: r.currency,
  budgetMinMinor: Number(r.budget_min_minor),
  budgetMaxMinor: Number(r.budget_max_minor),
  district: r.district,
  closesAt: r.closes_at,
  state: r.state,
  acceptedBidId: r.accepted_bid_id,
  createdAt: r.created_at,
});

export const BID_SELECT = `SELECT b.id, b.tender_id, b.business_id, a.display_name AS business_name, b.price_minor,
    b.note, b.valid_until, b.commission_minor, b.state, b.created_at
  FROM tender.bid b JOIN business.business_accounts a ON a.id = b.business_id`;

export const toBid = (r: Record<string, unknown>): BidRow => ({
  id: r["id"] as string,
  tenderId: r["tender_id"] as string,
  businessId: r["business_id"] as string,
  businessName: r["business_name"] as string,
  priceMinor: Number(r["price_minor"]),
  note: r["note"] as string,
  validUntil: r["valid_until"] as Date,
  commissionMinor: Number(r["commission_minor"]),
  state: r["state"] as BidState,
  createdAt: r["created_at"] as Date,
});

export const AWARD_SELECT = `SELECT w.id, w.tender_id, w.business_id, a.display_name AS business_name, w.title,
    w.currency, w.face_value_minor, w.code, w.state, w.expires_at
  FROM tender.award w JOIN business.business_accounts a ON a.id = w.business_id`;

export const toAward = (r: Record<string, unknown>): AwardRow => ({
  id: r["id"] as string,
  tenderId: r["tender_id"] as string,
  businessId: r["business_id"] as string,
  businessName: r["business_name"] as string,
  title: r["title"] as string,
  currency: r["currency"] as "AUD" | "IDR",
  faceValueMinor: Number(r["face_value_minor"]),
  code: r["code"] as string,
  state: r["state"] as AwardRow["state"],
  expiresAt: r["expires_at"] as Date,
});

export type TenderAuditAction =
  "posted" | "bid" | "accepted" | "bid_lost" | "awarded" | "expired" | "withdrawn";
