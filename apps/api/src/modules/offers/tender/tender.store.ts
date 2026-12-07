import type { Pool, PoolClient } from "pg";
import type { TenderCategory } from "@yourtal/contracts/tender/tender";
import { firstRow, inTransaction } from "../offers-db";
import { AWARD_SELECT, BID_SELECT, toAward, toBid, toTender } from "./tender-rows";
import type {
  AwardRow,
  BidRow,
  Db,
  RawTender,
  Region,
  TenderAuditAction,
  TenderRow,
} from "./tender-rows";

export type { AwardRow, BidRow, TenderAuditAction, TenderRow } from "./tender-rows";

/** The `tender` schema, in plain SQL. */
export class TenderStore {
  constructor(readonly pool: Pool) {}

  transaction<T>(work: (client: PoolClient) => Promise<T>): Promise<T> {
    return inTransaction(this.pool, work);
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
    return toTender(firstRow(rows, "tender insert"));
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
    const { rows } = await db.query<Record<string, unknown>>(`${BID_SELECT} WHERE b.id = $1`, [
      bidId,
    ]);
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
    return firstRow(rows, "tender award insert").id;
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
