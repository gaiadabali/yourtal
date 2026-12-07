import type { Pool, PoolClient } from "pg";
import type { BidState, TenderCategory, TenderState } from "@yourtal/contracts/tender/tender";

type Region = "AU" | "ID";
type Db = Pool | PoolClient;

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

/* eslint-disable @typescript-eslint/naming-convention -- rows are Postgres's snake_case */
interface RawTender {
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
/* eslint-enable @typescript-eslint/naming-convention */

const toTender = (r: RawTender): TenderRow => ({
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

const BID_SELECT = `SELECT b.id, b.tender_id, b.business_id, a.display_name AS business_name, b.price_minor,
    b.note, b.valid_until, b.commission_minor, b.state, b.created_at
  FROM tender.bid b JOIN business.business_accounts a ON a.id = b.business_id`;

const toBid = (r: Record<string, unknown>): BidRow => ({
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

const AWARD_SELECT = `SELECT w.id, w.tender_id, w.business_id, a.display_name AS business_name, w.title,
    w.currency, w.face_value_minor, w.code, w.state, w.expires_at
  FROM tender.award w JOIN business.business_accounts a ON a.id = w.business_id`;

const toAward = (r: Record<string, unknown>): AwardRow => ({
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

/** The `tender` schema, in plain SQL. */
export class TenderStore {
  constructor(readonly pool: Pool) {}

  async transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      const result = await work(client);
      await client.query("COMMIT");
      return result;
    } catch (error) {
      await client.query("ROLLBACK");
      throw error;
    } finally {
      client.release();
    }
  }

  async memberCounts(
    db: Db,
    userId: string,
    since: Date,
  ): Promise<{ open: number; recent: number }> {
    const { rows } = await db.query<{ open: string; recent: string }>(
      `SELECT count(*) FILTER (WHERE state = 'open')::text AS open,
              count(*) FILTER (WHERE created_at > $2)::text AS recent
         FROM tender.tender WHERE user_id = $1`,
      [userId, since],
    );
    return { open: Number(rows[0]?.open ?? 0), recent: Number(rows[0]?.recent ?? 0) };
  }

  async insertTender(
    db: Db,
    t: Omit<TenderRow, "id" | "state" | "acceptedBidId" | "createdAt"> & { createdAt: Date },
  ): Promise<TenderRow> {
    const { rows } = await db.query<RawTender>(
      `INSERT INTO tender.tender (region, user_id, title, category, currency, budget_min_minor, budget_max_minor,
         district, closes_at, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [
        t.region,
        t.userId,
        t.title,
        t.category,
        t.currency,
        t.budgetMinMinor,
        t.budgetMaxMinor,
        t.district,
        t.closesAt,
        t.createdAt,
      ],
    );
    return toTender(rows[0]!);
  }

  async findTender(db: Db, id: string, lock = false): Promise<TenderRow | null> {
    const { rows } = await db.query<RawTender>(
      `SELECT * FROM tender.tender WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0] === undefined ? null : toTender(rows[0]);
  }

  async tendersOfMember(userId: string): Promise<TenderRow[]> {
    const { rows } = await this.pool.query<RawTender>(
      `SELECT * FROM tender.tender WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId],
    );
    return rows.map(toTender);
  }

  /** Open in the region, plus any this business bid on in the last 30 days. */
  async tendersForBusiness(
    businessId: string,
    region: Region,
    now: Date,
    category: TenderCategory | undefined,
  ): Promise<TenderRow[]> {
    const { rows } = await this.pool.query<RawTender>(
      `SELECT t.* FROM tender.tender t
        WHERE t.region = $2
          AND (($3::text IS NULL OR t.category = $3) AND t.state = 'open' AND t.closes_at > $1
               OR EXISTS (SELECT 1 FROM tender.bid b WHERE b.tender_id = t.id AND b.business_id = $4
                            AND b.created_at > $1 - interval '30 days'))
        ORDER BY (t.state = 'open' AND t.closes_at > $1) DESC, t.closes_at ASC
        LIMIT 100`,
      [now, region, category ?? null, businessId],
    );
    return rows.map(toTender);
  }

  async bidsOn(db: Db, tenderIds: readonly string[]): Promise<BidRow[]> {
    if (tenderIds.length === 0) return [];
    const { rows } = await db.query(
      `${BID_SELECT} WHERE b.tender_id = ANY($1::uuid[]) ORDER BY b.price_minor, b.created_at`,
      [tenderIds],
    );
    return rows.map(toBid);
  }

  async findBid(db: Db, bidId: string): Promise<BidRow | null> {
    const { rows } = await db.query(`${BID_SELECT} WHERE b.id = $1`, [bidId]);
    return rows[0] === undefined ? null : toBid(rows[0]);
  }

  async businessBidsSince(db: Db, businessId: string, since: Date): Promise<number> {
    const { rows } = await db.query<{ n: string }>(
      `SELECT count(*)::text AS n FROM tender.bid WHERE business_id = $1 AND created_at > $2`,
      [businessId, since],
    );
    return Number(rows[0]?.n ?? 0);
  }

  /** `null` when this business already has an offer on the tender. */
  async insertBid(
    db: Db,
    b: {
      tenderId: string;
      region: Region;
      businessId: string;
      currency: "AUD" | "IDR";
      priceMinor: number;
      note: string;
      validUntil: Date;
      placedBy: string;
      createdAt: Date;
    },
  ): Promise<string | null> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO tender.bid (tender_id, region, business_id, currency, price_minor, note, valid_until, placed_by, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (tender_id, business_id) DO NOTHING RETURNING id`,
      [
        b.tenderId,
        b.region,
        b.businessId,
        b.currency,
        b.priceMinor,
        b.note,
        b.validUntil,
        b.placedBy,
        b.createdAt,
      ],
    );
    return rows[0]?.id ?? null;
  }

  async accept(db: Db, tenderId: string, bidId: string): Promise<void> {
    await db.query(
      `UPDATE tender.tender SET state = 'accepted', accepted_bid_id = $2 WHERE id = $1`,
      [tenderId, bidId],
    );
    await db.query(`UPDATE tender.bid SET state = 'won' WHERE id = $1`, [bidId]);
    await db.query(
      `UPDATE tender.bid SET state = 'lost' WHERE tender_id = $1 AND id <> $2 AND state = 'active'`,
      [tenderId, bidId],
    );
  }

  async insertAward(
    db: Db,
    a: {
      tenderId: string;
      bidId: string;
      region: Region;
      userId: string;
      businessId: string;
      title: string;
      currency: "AUD" | "IDR";
      faceValueMinor: number;
      commissionMinor: number;
      code: string;
      expiresAt: Date;
    },
  ): Promise<string> {
    const { rows } = await db.query<{ id: string }>(
      `INSERT INTO tender.award (tender_id, bid_id, region, user_id, business_id, title, currency,
         face_value_minor, commission_minor, code, expires_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) RETURNING id`,
      [
        a.tenderId,
        a.bidId,
        a.region,
        a.userId,
        a.businessId,
        a.title,
        a.currency,
        a.faceValueMinor,
        a.commissionMinor,
        a.code,
        a.expiresAt,
      ],
    );
    return rows[0]!.id;
  }

  async awardsOf(userId: string, tenderIds?: readonly string[]): Promise<AwardRow[]> {
    const { rows } =
      tenderIds === undefined
        ? await this.pool.query(
            `${AWARD_SELECT} WHERE w.user_id = $1 ORDER BY w.created_at DESC LIMIT 100`,
            [userId],
          )
        : await this.pool.query(
            `${AWARD_SELECT} WHERE w.user_id = $1 AND w.tender_id = ANY($2::uuid[])`,
            [userId, tenderIds],
          );
    return rows.map(toAward);
  }

  async businessOf(
    db: Db,
    businessId: string,
  ): Promise<{ region: Region; displayName: string; counter: boolean; suspended: boolean } | null> {
    const { rows } = await db.query<{
      region: Region;
      display_name: string;
      counter: boolean;
      suspended: boolean;
    }>(
      `SELECT region, display_name, roles ? 'redeemer' AS counter, suspended_at IS NOT NULL AS suspended
         FROM business.business_accounts WHERE id = $1`,
      [businessId],
    );
    const r = rows[0];
    return r === undefined
      ? null
      : {
          region: r.region,
          displayName: r.display_name,
          counter: r.counter,
          suspended: r.suspended,
        };
  }

  async audit(
    db: Db,
    input: {
      tenderId: string;
      region: Region;
      action: TenderAuditAction;
      actorKind: "member" | "business_user" | "system";
      actorRef: string;
      detail?: Record<string, unknown>;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO tender.audit (tender_id, region, action, actor_kind, actor_ref, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.tenderId,
        input.region,
        input.action,
        input.actorKind,
        input.actorRef,
        JSON.stringify(input.detail ?? {}),
      ],
    );
  }

  /** Closes what has run out. Returns the tenders that expired, for their notices. */
  async expire(now: Date): Promise<TenderRow[]> {
    return this.transaction(async (tx) => {
      const { rows } = await tx.query<RawTender>(
        `UPDATE tender.tender SET state = 'expired'
          WHERE state = 'open' AND closes_at <= $1 RETURNING *`,
        [now],
      );
      const expired = rows.map(toTender);
      await tx.query(
        `UPDATE tender.bid SET state = 'expired'
          WHERE state = 'active' AND (valid_until <= $1 OR tender_id = ANY($2::uuid[]))`,
        [now, expired.map((t) => t.id)],
      );
      await tx.query(
        `UPDATE tender.award SET state = 'expired' WHERE state = 'ready' AND expires_at <= $1`,
        [now],
      );
      for (const t of expired) {
        await this.audit(tx, {
          tenderId: t.id,
          region: t.region,
          action: "expired",
          actorKind: "system",
          actorRef: "tender-expiry",
        });
      }
      return expired;
    });
  }
}
