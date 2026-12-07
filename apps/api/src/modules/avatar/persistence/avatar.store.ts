import type pg from "pg";
import { avatarNameKey } from "../naming/avatar-name";
import type { AvatarRegion } from "../contacts/avatar-contact-provider";

/** One `identity.avatar` row. */
export interface AvatarRecord {
  readonly userId: string;
  readonly region: AvatarRegion;
  readonly name: string;
  readonly phone: string | null;
  readonly poBox: string | null;
  readonly contactsProvider: string | null;
  readonly regenWindowStartedAt: Date | null;
  readonly regenCount: number;
}

export interface RegenWindow {
  readonly startedAt: Date | null;
  readonly count: number;
}

export interface IssuedContacts {
  readonly provider: string;
  readonly phone?: { readonly value: string; readonly providerRef: string };
  readonly poBox?: { readonly value: string; readonly providerRef: string };
}

export interface AvatarStore {
  find(userId: string): Promise<AvatarRecord | null>;
  /** `name_taken` when another member holds the name or it is retired; an existing row is returned as is. */
  insert(userId: string, region: AvatarRegion, name: string): Promise<AvatarRecord | "name_taken">;
  /**
   * Renames only if the window is still `expected` (a concurrent regeneration answers `stale`),
   * and only to a name nobody holds and nobody ever held (`name_taken`). The old name is retired.
   */
  rename(
    userId: string,
    name: string,
    expected: RegenWindow,
    next: RegenWindow,
  ): Promise<"renamed" | "name_taken" | "stale">;
  /** Fills empty slots only: an issued contact is never overwritten. */
  setContacts(userId: string, contacts: IssuedContacts): Promise<void>;
  /** The member's active Spambank address, which is the avatar's email. */
  emailOf(userId: string): Promise<string | null>;
}

interface Row {
  user_id: string;
  region: AvatarRegion;
  name: string;
  phone: string | null;
  po_box: string | null;
  contacts_provider: string | null;
  regen_window_started_at: Date | null;
  regen_count: number;
}

const COLUMNS =
  "user_id, region, name, phone, po_box, contacts_provider, regen_window_started_at, regen_count";

const toRecord = (row: Row): AvatarRecord => ({
  userId: row.user_id,
  region: row.region,
  name: row.name,
  phone: row.phone,
  poBox: row.po_box,
  contactsProvider: row.contacts_provider,
  regenWindowStartedAt: row.regen_window_started_at,
  regenCount: row.regen_count,
});

const isUniqueViolation = (error: unknown): boolean =>
  typeof error === "object" && error !== null && (error as { code?: unknown }).code === "23505";

/** Raw `pg`, like Spambank's stores: a handful of statements, each one round trip. */
export class PgAvatarStore implements AvatarStore {
  constructor(private readonly pool: pg.Pool) {}

  async find(userId: string): Promise<AvatarRecord | null> {
    const { rows } = await this.pool.query<Row>(
      `SELECT ${COLUMNS} FROM identity.avatar WHERE user_id = $1`,
      [userId],
    );
    return rows[0] === undefined ? null : toRecord(rows[0]);
  }

  async insert(
    userId: string,
    region: AvatarRegion,
    name: string,
  ): Promise<AvatarRecord | "name_taken"> {
    try {
      const { rows } = await this.pool.query<Row>(
        `INSERT INTO identity.avatar (user_id, region, name, name_key) VALUES ($1, $2, $3, $4)
         ON CONFLICT DO NOTHING RETURNING ${COLUMNS}`,
        [userId, region, name, avatarNameKey(name)],
      );
      if (rows[0] !== undefined) return toRecord(rows[0]);
      return (await this.find(userId)) ?? "name_taken";
    } catch (error) {
      // A retired name: the table's trigger refuses it as a unique violation.
      if (isUniqueViolation(error)) return "name_taken";
      throw error;
    }
  }

  async rename(
    userId: string,
    name: string,
    expected: RegenWindow,
    next: RegenWindow,
  ): Promise<"renamed" | "name_taken" | "stale"> {
    try {
      // One statement: the new name lands and the old one is retired for ever, or neither.
      const { rows } = await this.pool.query<{ renamed: number }>(
        `WITH old AS (
           SELECT name_key FROM identity.avatar
            WHERE user_id = $1 AND regen_count = $6
              AND regen_window_started_at IS NOT DISTINCT FROM $7),
         renamed AS (
           UPDATE identity.avatar
              SET name = $2, name_key = $3, regen_window_started_at = $4, regen_count = $5,
                  updated_at = now()
            WHERE user_id = $1 AND regen_count = $6
              AND regen_window_started_at IS NOT DISTINCT FROM $7
           RETURNING 1),
         retired AS (
           INSERT INTO identity.avatar_retired_name (name_key)
           SELECT name_key FROM old WHERE EXISTS (SELECT 1 FROM renamed)
           ON CONFLICT DO NOTHING)
         SELECT count(*)::int AS renamed FROM renamed`,
        [
          userId,
          name,
          avatarNameKey(name),
          next.startedAt,
          next.count,
          expected.count,
          expected.startedAt,
        ],
      );
      const rowCount = rows[0]?.renamed ?? 0;
      return rowCount === 1 ? "renamed" : "stale";
    } catch (error) {
      if (isUniqueViolation(error)) return "name_taken";
      throw error;
    }
  }

  async setContacts(userId: string, contacts: IssuedContacts): Promise<void> {
    await this.pool.query(
      `UPDATE identity.avatar
          SET phone = COALESCE(phone, $2), phone_ref = COALESCE(phone_ref, $3),
              po_box = COALESCE(po_box, $4), po_box_ref = COALESCE(po_box_ref, $5),
              contacts_provider = COALESCE(contacts_provider, $6), updated_at = now()
        WHERE user_id = $1 AND (contacts_provider IS NULL OR contacts_provider = $6)`,
      [
        userId,
        contacts.phone?.value ?? null,
        contacts.phone?.providerRef ?? null,
        contacts.poBox?.value ?? null,
        contacts.poBox?.providerRef ?? null,
        contacts.provider,
      ],
    );
  }

  async emailOf(userId: string): Promise<string | null> {
    const { rows } = await this.pool.query<{ address: string }>(
      `SELECT local_part || '@' || domain AS address FROM spambank.mailbox
        WHERE user_id = $1 AND status = 'active'`,
      [userId],
    );
    return rows[0]?.address ?? null;
  }
}
