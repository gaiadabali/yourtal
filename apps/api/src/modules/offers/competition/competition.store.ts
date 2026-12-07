import type { Pool, PoolClient } from "pg";
import type {
  CompetitionJurisdiction,
  CompetitionMode,
  CompetitionState,
} from "@yourtal/contracts/competition/competition";
import type { BusinessFacingMember } from "@yourtal/contracts/avatar/avatar";

type Region = "AU" | "ID";
type Db = Pool | PoolClient;

export interface CompetitionRow {
  readonly id: string;
  readonly businessId: string;
  readonly region: Region;
  readonly jurisdiction: CompetitionJurisdiction;
  readonly mode: CompetitionMode;
  readonly title: string;
  readonly prizeTitle: string;
  readonly prizeDescription: string;
  readonly prizeValidDays: number;
  readonly terms: string;
  readonly opensAt: Date;
  readonly closesAt: Date;
  readonly state: CompetitionState;
  readonly seedCommitment: string;
  readonly createdAt: Date;
}

export interface EntryRow {
  readonly id: string;
  readonly competitionId: string;
  readonly userId: string;
  readonly member: BusinessFacingMember;
  readonly enteredAt: Date;
}

export interface DrawRow {
  readonly algorithm: string;
  readonly seed: string;
  readonly entriesDigest: string;
  readonly entryCount: number;
  readonly winnerIndex: number | null;
  readonly winnerEntryId: string | null;
  readonly drawnAt: Date;
}

export interface AuditRow {
  readonly action: string;
  readonly actorKind: string;
  readonly actorRef: string;
  readonly detail: Record<string, unknown>;
  readonly at: Date;
}

export interface NewCompetition {
  readonly businessId: string;
  readonly region: Region;
  readonly jurisdiction: CompetitionJurisdiction;
  readonly mode: CompetitionMode;
  readonly title: string;
  readonly prizeTitle: string;
  readonly prizeDescription: string;
  readonly prizeValidDays: number;
  readonly terms: string;
  readonly opensAt: Date;
  readonly closesAt: Date;
  readonly seedCommitment: string;
  readonly seedSecret: string;
  readonly createdBy: string;
}

const COMPETITION_COLUMNS = `id, business_id, region, jurisdiction, mode, title, prize_title, prize_description,
  prize_valid_days, terms, opens_at, closes_at, state, seed_commitment, created_at`;

interface RawCompetition {
  id: string;
  business_id: string;
  region: Region;
  jurisdiction: CompetitionJurisdiction;
  mode: CompetitionMode;
  title: string;
  prize_title: string;
  prize_description: string;
  prize_valid_days: number;
  terms: string;
  opens_at: Date;
  closes_at: Date;
  state: CompetitionState;
  seed_commitment: string;
  created_at: Date;
}

const toCompetition = (r: RawCompetition): CompetitionRow => ({
  id: r.id,
  businessId: r.business_id,
  region: r.region,
  jurisdiction: r.jurisdiction,
  mode: r.mode,
  title: r.title,
  prizeTitle: r.prize_title,
  prizeDescription: r.prize_description,
  prizeValidDays: r.prize_valid_days,
  terms: r.terms,
  opensAt: r.opens_at,
  closesAt: r.closes_at,
  state: r.state,
  seedCommitment: r.seed_commitment,
  createdAt: r.created_at,
});

interface RawEntry {
  id: string;
  competition_id: string;
  user_id: string;
  avatar_name: string;
  avatar_email: string | null;
  avatar_phone: string | null;
  avatar_po_box: string | null;
  entered_at: Date;
}

const toEntry = (r: RawEntry): EntryRow => ({
  id: r.id,
  competitionId: r.competition_id,
  userId: r.user_id,
  member: {
    avatarName: r.avatar_name,
    avatarEmail: r.avatar_email,
    avatarPhone: r.avatar_phone,
    avatarPoBox: r.avatar_po_box,
  },
  enteredAt: r.entered_at,
});

/** The `competition` schema, in plain SQL. Every read names its region or its business. */
export class CompetitionStore {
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

  async businessRegion(id: string): Promise<Region | null> {
    const { rows } = await this.pool.query<{ region: Region }>(
      `SELECT region FROM business.business_accounts WHERE id = $1`,
      [id],
    );
    return rows[0]?.region ?? null;
  }

  async businessNames(ids: readonly string[]): Promise<Map<string, string>> {
    const unique = [...new Set(ids)];
    if (unique.length === 0) return new Map();
    const { rows } = await this.pool.query<{ id: string; display_name: string }>(
      `SELECT id, display_name FROM business.business_accounts WHERE id = ANY($1::uuid[])`,
      [unique],
    );
    return new Map(rows.map((r) => [r.id, r.display_name]));
  }

  async grantedJurisdictions(businessId: string): Promise<CompetitionJurisdiction[]> {
    const { rows } = await this.pool.query<{ jurisdiction: CompetitionJurisdiction }>(
      `SELECT jurisdiction FROM competition.business_permit
        WHERE business_id = $1 AND status = 'granted' ORDER BY jurisdiction`,
      [businessId],
    );
    return rows.map((r) => r.jurisdiction);
  }

  async setPermit(input: {
    businessId: string;
    region: Region;
    jurisdiction: CompetitionJurisdiction;
    status: "granted" | "revoked";
    permitRef: string | null;
    setBy: string;
  }): Promise<{ setAt: Date; permitRef: string | null }> {
    const { rows } = await this.pool.query<{ set_at: Date; permit_ref: string | null }>(
      `INSERT INTO competition.business_permit (business_id, region, jurisdiction, status, permit_ref, set_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (business_id, jurisdiction) DO UPDATE
          SET status = EXCLUDED.status,
              permit_ref = coalesce(EXCLUDED.permit_ref, competition.business_permit.permit_ref),
              set_by = EXCLUDED.set_by, set_at = now()
       RETURNING set_at, permit_ref`,
      [
        input.businessId,
        input.region,
        input.jurisdiction,
        input.status,
        input.permitRef,
        input.setBy,
      ],
    );
    return { setAt: rows[0]!.set_at, permitRef: rows[0]!.permit_ref };
  }

  async insert(db: Db, c: NewCompetition): Promise<CompetitionRow> {
    const { rows } = await db.query<RawCompetition>(
      `INSERT INTO competition.competition (business_id, region, jurisdiction, mode, title, prize_title,
         prize_description, prize_valid_days, terms, opens_at, closes_at, seed_commitment, seed_secret, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
       RETURNING ${COMPETITION_COLUMNS}`,
      [
        c.businessId,
        c.region,
        c.jurisdiction,
        c.mode,
        c.title,
        c.prizeTitle,
        c.prizeDescription,
        c.prizeValidDays,
        c.terms,
        c.opensAt,
        c.closesAt,
        c.seedCommitment,
        c.seedSecret,
        c.createdBy,
      ],
    );
    return toCompetition(rows[0]!);
  }

  async find(db: Db, id: string, lock = false): Promise<CompetitionRow | null> {
    const { rows } = await db.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition WHERE id = $1${lock ? " FOR UPDATE" : ""}`,
      [id],
    );
    return rows[0] === undefined ? null : toCompetition(rows[0]);
  }

  async seedOf(db: Db, id: string): Promise<string> {
    const { rows } = await db.query<{ seed_secret: string }>(
      `SELECT seed_secret FROM competition.competition WHERE id = $1`,
      [id],
    );
    return rows[0]!.seed_secret;
  }

  async listForBusiness(businessId: string): Promise<CompetitionRow[]> {
    const { rows } = await this.pool.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition
        WHERE business_id = $1 ORDER BY created_at DESC LIMIT 100`,
      [businessId],
    );
    return rows.map(toCompetition);
  }

  /** Open now, or closed within the last 30 days (so results stay visible), in one region. */
  async listForMembers(region: Region, now: Date): Promise<CompetitionRow[]> {
    const { rows } = await this.pool.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition
        WHERE region = $1 AND state <> 'cancelled' AND opens_at <= $2
          AND closes_at > $2 - interval '30 days'
        ORDER BY (state = 'open' AND closes_at > $2) DESC, closes_at ASC LIMIT 100`,
      [region, now],
    );
    return rows.map(toCompetition);
  }

  async listAll(limit: number): Promise<CompetitionRow[]> {
    const { rows } = await this.pool.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition ORDER BY created_at DESC LIMIT $1`,
      [limit],
    );
    return rows.map(toCompetition);
  }

  async entryCounts(ids: readonly string[]): Promise<Map<string, number>> {
    if (ids.length === 0) return new Map();
    const { rows } = await this.pool.query<{ competition_id: string; n: string }>(
      `SELECT competition_id, count(*)::text AS n FROM competition.entry
        WHERE competition_id = ANY($1::uuid[]) GROUP BY competition_id`,
      [ids],
    );
    return new Map(rows.map((r) => [r.competition_id, Number(r.n)]));
  }

  async entriesOfUser(userId: string, ids: readonly string[]): Promise<Map<string, EntryRow>> {
    if (ids.length === 0) return new Map();
    const { rows } = await this.pool.query<RawEntry>(
      `SELECT * FROM competition.entry WHERE user_id = $1 AND competition_id = ANY($2::uuid[])`,
      [userId, ids],
    );
    return new Map(rows.map((r) => [r.competition_id, toEntry(r)]));
  }

  async myEntries(userId: string): Promise<string[]> {
    const { rows } = await this.pool.query<{ competition_id: string }>(
      `SELECT competition_id FROM competition.entry WHERE user_id = $1 ORDER BY entered_at DESC LIMIT 100`,
      [userId],
    );
    return rows.map((r) => r.competition_id);
  }

  async findMany(ids: readonly string[]): Promise<CompetitionRow[]> {
    if (ids.length === 0) return [];
    const { rows } = await this.pool.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition WHERE id = ANY($1::uuid[])`,
      [ids],
    );
    return rows.map(toCompetition);
  }

  /** `null` when this member already entered (the UNIQUE decides, not a read). */
  async insertEntry(
    db: Db,
    input: { competitionId: string; region: Region; userId: string; member: BusinessFacingMember },
  ): Promise<EntryRow | null> {
    const { rows } = await db.query<RawEntry>(
      `INSERT INTO competition.entry (competition_id, region, user_id, avatar_name, avatar_email, avatar_phone, avatar_po_box)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (competition_id, user_id) DO NOTHING
       RETURNING *`,
      [
        input.competitionId,
        input.region,
        input.userId,
        input.member.avatarName,
        input.member.avatarEmail,
        input.member.avatarPhone,
        input.member.avatarPoBox,
      ],
    );
    return rows[0] === undefined ? null : toEntry(rows[0]);
  }

  /** Draw order: entry time, then id. The digest is over exactly this order. */
  async entriesInDrawOrder(db: Db, competitionId: string): Promise<EntryRow[]> {
    const { rows } = await db.query<RawEntry>(
      `SELECT * FROM competition.entry WHERE competition_id = $1 ORDER BY entered_at, id`,
      [competitionId],
    );
    return rows.map(toEntry);
  }

  async entriesForBusiness(competitionId: string, limit: number): Promise<EntryRow[]> {
    const { rows } = await this.pool.query<RawEntry>(
      `SELECT * FROM competition.entry WHERE competition_id = $1 ORDER BY entered_at, id LIMIT $2`,
      [competitionId, limit],
    );
    return rows.map(toEntry);
  }

  async findEntry(db: Db, entryId: string): Promise<EntryRow | null> {
    const { rows } = await db.query<RawEntry>(`SELECT * FROM competition.entry WHERE id = $1`, [
      entryId,
    ]);
    return rows[0] === undefined ? null : toEntry(rows[0]);
  }

  async insertDraw(
    db: Db,
    input: { competitionId: string; region: Region; drawnBy: string } & Omit<DrawRow, "drawnAt">,
  ): Promise<void> {
    await db.query(
      `INSERT INTO competition.draw (competition_id, region, algorithm, seed, entries_digest, entry_count,
         winner_index, winner_entry_id, drawn_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [
        input.competitionId,
        input.region,
        input.algorithm,
        input.seed,
        input.entriesDigest,
        input.entryCount,
        input.winnerIndex,
        input.winnerEntryId,
        input.drawnBy,
      ],
    );
    await db.query(`UPDATE competition.competition SET state = 'drawn' WHERE id = $1`, [
      input.competitionId,
    ]);
  }

  async draws(ids: readonly string[]): Promise<Map<string, DrawRow>> {
    if (ids.length === 0) return new Map();
    const { rows } = await this.pool.query<{
      competition_id: string;
      algorithm: string;
      seed: string;
      entries_digest: string;
      entry_count: number;
      winner_index: number | null;
      winner_entry_id: string | null;
      drawn_at: Date;
    }>(`SELECT * FROM competition.draw WHERE competition_id = ANY($1::uuid[])`, [ids]);
    return new Map(
      rows.map((r) => [
        r.competition_id,
        {
          algorithm: r.algorithm,
          seed: r.seed,
          entriesDigest: r.entries_digest,
          entryCount: r.entry_count,
          winnerIndex: r.winner_index,
          winnerEntryId: r.winner_entry_id,
          drawnAt: r.drawn_at,
        },
      ]),
    );
  }

  async audit(
    db: Db,
    input: {
      competitionId: string;
      region: Region;
      action: "created" | "entered" | "drawn" | "winner_notified" | "prize_issued" | "cancelled";
      actorKind: "business_user" | "member" | "system" | "staff";
      actorRef: string;
      detail?: Record<string, unknown>;
    },
  ): Promise<void> {
    await db.query(
      `INSERT INTO competition.audit (competition_id, region, action, actor_kind, actor_ref, detail)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
      [
        input.competitionId,
        input.region,
        input.action,
        input.actorKind,
        input.actorRef,
        JSON.stringify(input.detail ?? {}),
      ],
    );
  }

  async auditRows(competitionId: string): Promise<AuditRow[]> {
    const { rows } = await this.pool.query<{
      action: string;
      actor_kind: string;
      actor_ref: string;
      detail: Record<string, unknown>;
      at: Date;
    }>(
      `SELECT action, actor_kind, actor_ref, detail, at FROM competition.audit
        WHERE competition_id = $1 ORDER BY id`,
      [competitionId],
    );
    return rows.map((r) => ({
      action: r.action,
      actorKind: r.actor_kind,
      actorRef: r.actor_ref,
      detail: r.detail,
      at: r.at,
    }));
  }
}
