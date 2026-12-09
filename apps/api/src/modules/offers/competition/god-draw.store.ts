import type { PoolClient } from "pg";
import type { CompetitionJurisdiction } from "@yourtal/contracts/competition/competition";
import { COMPETITION_COLUMNS, toCompetition } from "./competition-rows";
import type { CompetitionRow, Db, RawCompetition, Region } from "./competition-rows";

/** GOD's house draws (WP5-T3), in plain SQL beside the competition store. */
export class GodDrawStore {
  /**
   * Serialises one decision per key until the transaction ends: creating a state's draw, or
   * entering one member. Two completions at once can then never both enter the same member.
   */
  async lock(tx: PoolClient, key: string): Promise<void> {
    await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [key]);
  }

  /** The house's open draws in a region; `jurisdiction` narrows to one state. */
  async openDraws(
    db: Db,
    houseId: string,
    region: Region,
    jurisdiction?: CompetitionJurisdiction,
  ): Promise<CompetitionRow[]> {
    const { rows } = await db.query<RawCompetition>(
      `SELECT ${COMPETITION_COLUMNS} FROM competition.competition
        WHERE promoter = 'god' AND business_id = $1 AND region = $2 AND state = 'open'
          AND ($3::text IS NULL OR jurisdiction = $3)
        ORDER BY opens_at, id`,
      [houseId, region, jurisdiction ?? null],
    );
    return rows.map(toCompetition);
  }

  /** Any GOD draw, any state, still open, that this member is already in. */
  async openEntryOf(
    db: Db,
    userId: string,
  ): Promise<{ competitionId: string; jurisdiction: CompetitionJurisdiction } | null> {
    const { rows } = await db.query<{
      competition_id: string;
      jurisdiction: CompetitionJurisdiction;
    }>(
      `SELECT e.competition_id, c.jurisdiction FROM competition.entry e
         JOIN competition.competition c ON c.id = e.competition_id
        WHERE e.user_id = $1 AND c.promoter = 'god' AND c.state = 'open'
        ORDER BY e.entered_at DESC LIMIT 1`,
      [userId],
    );
    const row = rows[0];
    return row === undefined
      ? null
      : { competitionId: row.competition_id, jurisdiction: row.jurisdiction };
  }

  /** The member's declared area (F116), or null when they set none. */
  async viewerPostcode(db: Db, userId: string): Promise<string | null> {
    const { rows } = await db.query<{ postcode: string }>(
      `SELECT postcode FROM me.viewer_area WHERE user_id = $1`,
      [userId],
    );
    return rows[0]?.postcode ?? null;
  }
}
