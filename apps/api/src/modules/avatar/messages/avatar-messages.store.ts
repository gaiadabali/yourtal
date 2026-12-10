import type pg from "pg";
import { AVATAR_MESSAGES_PER_BUSINESS_PER_DAY } from "@yourtal/contracts/avatar/avatar-inbox";
import type {
  AvatarMessageChannel,
  AvatarMessageTarget,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";

export type TargetKind = "entry" | "claim" | "prize";

/** The member a target stands for. Server side only: it never reaches a business. */
export interface ResolvedTarget {
  readonly kind: TargetKind;
  readonly id: string;
  readonly userId: string;
  readonly region: AvatarRegion;
}

export interface NewMessage {
  readonly businessId: string;
  readonly target: ResolvedTarget;
  readonly channel: AvatarMessageChannel;
  readonly subject: string;
  readonly body: string;
  readonly sentBy: string;
}

export type Reservation =
  | { readonly ok: true; readonly id: string; readonly sentAt: Date }
  | { readonly ok: false; readonly reason: "already_sent_today" | "business_daily_limit" };

export interface AvatarMessageStore {
  /** The member behind a target of THIS business, or null (missing and another business's alike). */
  resolveTarget(businessId: string, target: AvatarMessageTarget): Promise<ResolvedTarget | null>;
  businessName(businessId: string): Promise<string>;
  /**
   * Records the message if both daily limits allow it: one per target per day (the unique index)
   * and 200 per business per day (a count), decided in one transaction under a per-business lock
   * so two parallel sends cannot both take the last slot.
   */
  reserve(message: NewMessage): Promise<Reservation>;
  /** Takes a recorded message back when its delivery failed, so nothing is left on record. */
  release(id: string): Promise<void>;
}

const KIND_OF: Readonly<Record<string, TargetKind>> = {
  entryId: "entry",
  claimId: "claim",
  prizeHoldingId: "prize",
};

/** Each target belongs to the business only through its competition or its claim. */
const QUERY: Readonly<Record<TargetKind, string>> = {
  entry: `SELECT e.id::text AS id, e.user_id, e.region
            FROM competition.entry e JOIN competition.competition c ON c.id = e.competition_id
           WHERE e.id = $1::uuid AND c.business_id = $2::uuid AND c.promoter = 'business'`,
  claim: `SELECT holding_id::text AS id, user_id, region FROM reward.holding_claim
           WHERE holding_id = $1::uuid AND business_id = $2 AND state <> 'cancelled'`,
  prize: `SELECT h.id::text AS id, h.user_id, h.region
            FROM reward.holding h
            JOIN competition.competition c ON h.external_ref = 'competition-prize:' || c.id::text
           WHERE h.id = $1::uuid AND h.kind = 'prize' AND c.business_id = $2::uuid
             AND c.promoter = 'business'`,
};

interface TargetRow {
  id: string;
  user_id: string;
  region: AvatarRegion;
}

/** Raw `pg` on the avatar module's pool, like the other avatar stores. */
export class PgAvatarMessageStore implements AvatarMessageStore {
  constructor(private readonly pool: pg.Pool) {}

  async resolveTarget(
    businessId: string,
    target: AvatarMessageTarget,
  ): Promise<ResolvedTarget | null> {
    const [field, id] = Object.entries(target)[0] ?? [];
    const kind = field === undefined ? undefined : KIND_OF[field];
    if (kind === undefined || typeof id !== "string") return null;
    const { rows } = await this.pool.query<TargetRow>(QUERY[kind], [id, businessId]);
    const row = rows[0];
    return row === undefined ? null : { kind, id, userId: row.user_id, region: row.region };
  }

  async businessName(businessId: string): Promise<string> {
    const { rows } = await this.pool.query<{ display_name: string }>(
      `SELECT display_name FROM business.business_accounts WHERE id = $1::uuid`,
      [businessId],
    );
    return rows[0]?.display_name ?? "";
  }

  async reserve(message: NewMessage): Promise<Reservation> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      // Serialises this business's sends only; released at COMMIT or ROLLBACK.
      await client.query(`SELECT pg_advisory_xact_lock(hashtextextended($1, 0))`, [
        `avatar_message:${message.businessId}`,
      ]);
      const inserted = await client.query<{ id: string; created_at: Date }>(
        `INSERT INTO identity.avatar_message
           (business_id, user_id, region, target_kind, target_id, channel, subject, body, sent_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
         ON CONFLICT (business_id, target_kind, target_id, created_day) DO NOTHING
         RETURNING id, created_at`,
        [
          message.businessId,
          message.target.userId,
          message.target.region,
          message.target.kind,
          message.target.id,
          message.channel,
          message.subject,
          message.body,
          message.sentBy,
        ],
      );
      const row = inserted.rows[0];
      if (row === undefined) {
        await client.query("ROLLBACK");
        return { ok: false, reason: "already_sent_today" };
      }
      const counted = await client.query<{ sent: number }>(
        `SELECT count(*)::int AS sent FROM identity.avatar_message
          WHERE business_id = $1 AND created_day = (now() AT TIME ZONE 'UTC')::date`,
        [message.businessId],
      );
      if ((counted.rows[0]?.sent ?? 0) > AVATAR_MESSAGES_PER_BUSINESS_PER_DAY) {
        await client.query("ROLLBACK");
        return { ok: false, reason: "business_daily_limit" };
      }
      await client.query("COMMIT");
      return { ok: true, id: row.id, sentAt: row.created_at };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async release(id: string): Promise<void> {
    await this.pool.query(`DELETE FROM identity.avatar_message WHERE id = $1`, [id]);
  }
}
