import { sql } from "drizzle-orm";
import type { ParticipationChannel } from "@yourtal/contracts/participation";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

/**
 * Two facts a session freezes at its start (owner 2026-12-07): the profile
 * uplift it earns, and the channel it came from. A code session also has its
 * playback stood in for: the verified code is the proof of participation, so
 * the whole length is recorded as covered and only the end quiz remains.
 */
export interface SessionExtrasRepository {
  setUplift(sessionId: string, upliftBps: number): Promise<void>;
  upliftOf(sessionId: string): Promise<number>;
  markCodeParticipation(
    sessionId: string,
    channel: Exclude<ParticipationChannel, "online">,
    durationSeconds: number,
  ): Promise<void>;
  channelOf(sessionId: string): Promise<ParticipationChannel>;
}

export const SESSION_EXTRAS_REPOSITORY = Symbol("SESSION_EXTRAS_REPOSITORY");

export class DrizzleSessionExtrasRepository implements SessionExtrasRepository {
  constructor(private readonly db: AppDb) {}

  async setUplift(sessionId: string, upliftBps: number): Promise<void> {
    await this.db.execute(
      sql`UPDATE watch.session SET uplift_bps = ${upliftBps} WHERE id = ${sessionId}`,
    );
  }

  async upliftOf(sessionId: string): Promise<number> {
    const result = await this.db.execute<{ uplift_bps: number }>(
      sql`SELECT uplift_bps FROM watch.session WHERE id = ${sessionId}`,
    );
    return result.rows[0]?.uplift_bps ?? 0;
  }

  async markCodeParticipation(
    sessionId: string,
    channel: Exclude<ParticipationChannel, "online">,
    durationSeconds: number,
  ): Promise<void> {
    await this.db.transaction(async (tx) => {
      await tx.execute(sql`UPDATE watch.session SET channel = ${channel} WHERE id = ${sessionId}`);
      // Overlapping spans merge when coverage is read, so this is safe beside any watched span.
      if (durationSeconds > 0) {
        await tx.execute(sql`
          INSERT INTO watch.coverage (session_id, from_second, to_second)
          VALUES (${sessionId}, 0, ${durationSeconds})`);
      }
    });
  }

  async channelOf(sessionId: string): Promise<ParticipationChannel> {
    const result = await this.db.execute<{ channel: ParticipationChannel }>(
      sql`SELECT channel FROM watch.session WHERE id = ${sessionId}`,
    );
    return result.rows[0]?.channel ?? "online";
  }
}
