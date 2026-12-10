import type pg from "pg";
import type {
  AvatarInboxChannel,
  AvatarInboxSource,
  AvatarInboxState,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";
import type { InboxCursor } from "./avatar-inbox.cursor";

/** One `identity.avatar_inbox_item` row. `dedupeKey` is never shown to the member. */
export interface InboxItemRecord {
  readonly id: string;
  readonly userId: string;
  readonly region: AvatarRegion;
  readonly channel: AvatarInboxChannel;
  readonly senderLabel: string;
  readonly businessId: string | null;
  readonly subject: string;
  readonly body: string;
  readonly simulated: boolean;
  readonly source: AvatarInboxSource;
  readonly state: AvatarInboxState;
  readonly createdAt: Date;
  /** `createdAt` with microseconds, for the cursor. */
  readonly createdKey: string;
}

export interface NewInboxItem {
  readonly userId: string;
  readonly region: AvatarRegion;
  readonly channel: AvatarInboxChannel;
  readonly senderLabel: string;
  readonly businessId: string | null;
  readonly subject: string;
  readonly body: string;
  readonly simulated: boolean;
  readonly source: AvatarInboxSource;
  readonly dedupeKey: string | null;
}

/** Every method takes the owner's `userId`: there is no way to name another member's item. */
export interface AvatarInboxStore {
  /** Newest first (created_at, then id), discarded items left out; `limit` rows after `after`. */
  list(userId: string, after: InboxCursor | null, limit: number): Promise<InboxItemRecord[]>;
  unreadCount(userId: string): Promise<number>;
  /** Includes a discarded item: the caller decides what that means. Null for anyone else's id. */
  find(userId: string, id: string): Promise<InboxItemRecord | null>;
  /** Moves the item only if it is in one of `from`; null when it is not (or not the owner's). */
  transition(
    userId: string,
    id: string,
    from: readonly AvatarInboxState[],
    to: AvatarInboxState,
  ): Promise<InboxItemRecord | null>;
  /** A repeated `dedupeKey` for the same member writes nothing and returns the first row. */
  insert(item: NewInboxItem): Promise<{ record: InboxItemRecord; created: boolean }>;
}

interface Row {
  id: string;
  user_id: string;
  region: AvatarRegion;
  channel: AvatarInboxChannel;
  sender_label: string;
  business_id: string | null;
  subject: string;
  body: string;
  simulated: boolean;
  source: AvatarInboxSource;
  state: AvatarInboxState;
  created_at: Date;
  created_key: string;
}

const COLUMNS = `id, user_id, region, channel, sender_label, business_id, subject, body, simulated,
  source, state, created_at,
  to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_key`;

const toRecord = (row: Row): InboxItemRecord => ({
  id: row.id,
  userId: row.user_id,
  region: row.region,
  channel: row.channel,
  senderLabel: row.sender_label,
  businessId: row.business_id,
  subject: row.subject,
  body: row.body,
  simulated: row.simulated,
  source: row.source,
  state: row.state,
  createdAt: row.created_at,
  createdKey: row.created_key,
});

/** Raw `pg` on the avatar module's pool, like `PgAvatarStore`: each call is one statement. */
export class PgAvatarInboxStore implements AvatarInboxStore {
  constructor(private readonly pool: pg.Pool) {}

  async list(userId: string, after: InboxCursor | null, limit: number): Promise<InboxItemRecord[]> {
    const { rows } = await this.pool.query<Row>(
      `SELECT ${COLUMNS} FROM identity.avatar_inbox_item
        WHERE user_id = $1 AND state <> 'discarded'
          AND ($2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid))
        ORDER BY created_at DESC, id DESC
        LIMIT $4`,
      [userId, after?.createdKey ?? null, after?.id ?? null, limit],
    );
    return rows.map(toRecord);
  }

  async unreadCount(userId: string): Promise<number> {
    const { rows } = await this.pool.query<{ unread: number }>(
      `SELECT count(*)::int AS unread FROM identity.avatar_inbox_item
        WHERE user_id = $1 AND state = 'unread'`,
      [userId],
    );
    return rows[0]?.unread ?? 0;
  }

  async find(userId: string, id: string): Promise<InboxItemRecord | null> {
    const { rows } = await this.pool.query<Row>(
      `SELECT ${COLUMNS} FROM identity.avatar_inbox_item WHERE id = $1 AND user_id = $2`,
      [id, userId],
    );
    return rows[0] === undefined ? null : toRecord(rows[0]);
  }

  async transition(
    userId: string,
    id: string,
    from: readonly AvatarInboxState[],
    to: AvatarInboxState,
  ): Promise<InboxItemRecord | null> {
    const { rows } = await this.pool.query<Row>(
      `UPDATE identity.avatar_inbox_item SET state = $4
        WHERE id = $1 AND user_id = $2 AND state = ANY($3::text[])
        RETURNING ${COLUMNS}`,
      [id, userId, [...from], to],
    );
    return rows[0] === undefined ? null : toRecord(rows[0]);
  }

  async insert(item: NewInboxItem): Promise<{ record: InboxItemRecord; created: boolean }> {
    const { rows } = await this.pool.query<Row>(
      `INSERT INTO identity.avatar_inbox_item
         (user_id, region, channel, sender_label, business_id, subject, body, simulated, source,
          dedupe_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       ON CONFLICT (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING
       RETURNING ${COLUMNS}`,
      [
        item.userId,
        item.region,
        item.channel,
        item.senderLabel,
        item.businessId,
        item.subject,
        item.body,
        item.simulated,
        item.source,
        item.dedupeKey,
      ],
    );
    if (rows[0] !== undefined) return { record: toRecord(rows[0]), created: true };
    // The key was already used: hand back the first item, whatever state it is in now.
    const existing = await this.pool.query<Row>(
      `SELECT ${COLUMNS} FROM identity.avatar_inbox_item WHERE user_id = $1 AND dedupe_key = $2`,
      [item.userId, item.dedupeKey],
    );
    const row = existing.rows[0];
    if (row === undefined) throw new Error("avatar inbox: the item vanished after a dedupe hit");
    return { record: toRecord(row), created: false };
  }
}
