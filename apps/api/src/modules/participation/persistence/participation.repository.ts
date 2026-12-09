import { sql } from "drizzle-orm";
import type { CodeBatch } from "@yourtal/contracts/profile/api";
import type {
  BroadcastMedium,
  CodeKind,
  ParticipationChannel,
  RedemptionState,
} from "@yourtal/contracts/participation";
import type { Region } from "@yourtal/contracts/region";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

export interface CodeCampaign {
  readonly codeId: string;
  readonly kind: CodeKind;
  readonly usedCount: number;
  readonly voided: boolean;
  readonly campaignId: string;
  readonly region: Region;
  readonly channel: ParticipationChannel;
  readonly audience: string;
}

export interface Redemption {
  readonly id: string;
  readonly campaignId: string;
  readonly channel: ParticipationChannel;
  readonly state: RedemptionState;
  readonly sessionId: string | null;
}

/** Campaign participation codes and their redemptions (20261207140000_participation_channels.sql). */
export interface ParticipationRepository {
  campaignChannel(
    campaignId: string,
  ): Promise<{ region: Region; channel: ParticipationChannel } | null>;
  createBatch(input: {
    campaignId: string;
    region: Region;
    channel: ParticipationChannel;
    kind: CodeKind;
    label: string;
    /** Only for `broadcast_response`: said on TV or on radio. */
    medium?: BroadcastMedium | undefined;
    createdBy: string;
    codes: readonly { hash: string; plain: string }[];
  }): Promise<string>;
  listBatches(campaignId: string): Promise<CodeBatch[]>;
  /** The plain codes once, then cleared; `null` when the batch is unknown, `"exported"` the second time. */
  exportBatch(
    campaignId: string,
    batchId: string,
  ): Promise<null | "exported" | { channel: string; kind: string; label: string; codes: string[] }>;
  findCode(hash: string): Promise<CodeCampaign | null>;
  redemptionFor(codeId: string, userId: string): Promise<Redemption | null>;
  /** Inserts a verified redemption and counts the use, or returns null when a one-use code was taken first. */
  redeem(input: { code: CodeCampaign; userId: string }): Promise<Redemption | null>;
  /** The member's verified redemption for this campaign that no session has taken yet. */
  openRedemption(userId: string, campaignId: string): Promise<Redemption | null>;
  attachSession(redemptionId: string, sessionId: string): Promise<void>;
  /** Marks the redemption behind a session completed, after its reward settled. */
  completeForSession(sessionId: string): Promise<void>;
  voidRedemption(
    campaignId: string,
    redemptionId: string,
  ): Promise<"voided" | "not_found" | "completed">;
}

export const PARTICIPATION_REPOSITORY = Symbol("PARTICIPATION_REPOSITORY");

type RedemptionRow = {
  id: string;
  campaign_id: string;
  channel: ParticipationChannel;
  state: RedemptionState;
  session_id: string | null;
};

const toRedemption = (row: RedemptionRow): Redemption => ({
  id: row.id,
  campaignId: row.campaign_id,
  channel: row.channel,
  state: row.state,
  sessionId: row.session_id,
});

export class DrizzleParticipationRepository implements ParticipationRepository {
  constructor(private readonly db: AppDb) {}

  async campaignChannel(
    campaignId: string,
  ): Promise<{ region: Region; channel: ParticipationChannel } | null> {
    const result = await this.db.execute<{ region: Region; channel: ParticipationChannel }>(sql`
      SELECT region, participation_channel AS channel FROM campaign.campaigns WHERE id::text = ${campaignId}`);
    return result.rows[0] ?? null;
  }

  async createBatch(input: {
    campaignId: string;
    region: Region;
    channel: ParticipationChannel;
    kind: CodeKind;
    label: string;
    medium?: BroadcastMedium | undefined;
    createdBy: string;
    codes: readonly { hash: string; plain: string }[];
  }): Promise<string> {
    return this.db.transaction(async (tx) => {
      const batch = await tx.execute<{ id: string }>(sql`
        INSERT INTO campaign.participation_code_batch (campaign_id, region, channel, kind, code_count, label, medium, created_by)
        VALUES (${input.campaignId}, ${input.region}, ${input.channel}, ${input.kind},
                ${input.codes.length}, ${input.label}, ${input.medium ?? null}, ${input.createdBy})
        RETURNING id`);
      const batchId = batch.rows[0]?.id;
      if (batchId === undefined) throw new Error("The code batch was not created.");
      for (const code of input.codes) {
        await tx.execute(sql`
          INSERT INTO campaign.participation_code (batch_id, campaign_id, region, code_hash, plain_code)
          VALUES (${batchId}, ${input.campaignId}, ${input.region}, ${code.hash}, ${code.plain})`);
      }
      return batchId;
    });
  }

  async listBatches(campaignId: string): Promise<CodeBatch[]> {
    const result = await this.db.execute<{
      id: string;
      channel: CodeBatch["channel"];
      kind: CodeKind;
      code_count: number;
      label: string;
      medium: BroadcastMedium | null;
      created_at: Date | string;
      exported: boolean;
      verified: string;
      completed: string;
      voided: string;
    }>(sql`
      SELECT b.id, b.channel, b.kind, b.code_count, b.label, b.medium, b.created_at,
             (b.exported_at IS NOT NULL) AS exported,
             count(r.id) FILTER (WHERE r.state = 'verified')  AS verified,
             count(r.id) FILTER (WHERE r.state = 'completed') AS completed,
             count(r.id) FILTER (WHERE r.state = 'voided')    AS voided
        FROM campaign.participation_code_batch b
        LEFT JOIN campaign.participation_code c ON c.batch_id = b.id
        LEFT JOIN campaign.participation_redemption r ON r.code_id = c.id
       WHERE b.campaign_id::text = ${campaignId}
       GROUP BY b.id
       ORDER BY b.created_at DESC`);
    return result.rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      kind: row.kind,
      count: row.code_count,
      label: row.label,
      medium: row.medium,
      createdAt: new Date(row.created_at).toISOString(),
      exported: row.exported,
      redemptions: {
        verified: Number(row.verified),
        completed: Number(row.completed),
        voided: Number(row.voided),
      },
    }));
  }

  async exportBatch(
    campaignId: string,
    batchId: string,
  ): Promise<
    null | "exported" | { channel: string; kind: string; label: string; codes: string[] }
  > {
    return this.db.transaction(async (tx) => {
      const batch = await tx.execute<{
        channel: string;
        kind: string;
        label: string;
        exported: boolean;
      }>(sql`
        SELECT channel, kind, label, (exported_at IS NOT NULL) AS exported
          FROM campaign.participation_code_batch
         WHERE id::text = ${batchId} AND campaign_id::text = ${campaignId}
         FOR UPDATE`);
      const row = batch.rows[0];
      if (row === undefined) return null;
      if (row.exported) return "exported";
      const codes = await tx.execute<{ plain_code: string }>(sql`
        SELECT plain_code FROM campaign.participation_code
         WHERE batch_id::text = ${batchId} AND plain_code IS NOT NULL ORDER BY plain_code`);
      await tx.execute(sql`
        UPDATE campaign.participation_code SET plain_code = NULL WHERE batch_id::text = ${batchId}`);
      await tx.execute(sql`
        UPDATE campaign.participation_code_batch SET exported_at = now() WHERE id::text = ${batchId}`);
      return {
        channel: row.channel,
        kind: row.kind,
        label: row.label,
        codes: codes.rows.map((code) => code.plain_code),
      };
    });
  }

  async findCode(hash: string): Promise<CodeCampaign | null> {
    const result = await this.db.execute<{
      code_id: string;
      kind: CodeKind;
      used_count: number;
      voided: boolean;
      campaign_id: string;
      region: Region;
      channel: ParticipationChannel;
      audience: string;
    }>(sql`
      SELECT c.id AS code_id, b.kind, c.used_count, (c.voided_at IS NOT NULL) AS voided,
             c.campaign_id, c.region, b.channel, k.audience
        FROM campaign.participation_code c
        JOIN campaign.participation_code_batch b ON b.id = c.batch_id
        JOIN campaign.campaigns k ON k.id = c.campaign_id
       WHERE c.code_hash = ${hash}`);
    const row = result.rows[0];
    if (row === undefined) return null;
    return {
      codeId: row.code_id,
      kind: row.kind,
      usedCount: row.used_count,
      voided: row.voided,
      campaignId: row.campaign_id,
      region: row.region,
      channel: row.channel,
      audience: row.audience,
    };
  }

  async redemptionFor(codeId: string, userId: string): Promise<Redemption | null> {
    const result = await this.db.execute<RedemptionRow>(sql`
      SELECT id, campaign_id, channel, state, session_id FROM campaign.participation_redemption
       WHERE code_id = ${codeId} AND user_id = ${userId}`);
    const row = result.rows[0];
    return row === undefined ? null : toRedemption(row);
  }

  async redeem(input: { code: CodeCampaign; userId: string }): Promise<Redemption | null> {
    return this.db.transaction(async (tx) => {
      // The row lock serialises two members racing for one one-use code.
      const locked = await tx.execute<{ used_count: number }>(sql`
        SELECT used_count FROM campaign.participation_code WHERE id = ${input.code.codeId} FOR UPDATE`);
      if (input.code.kind === "one_use" && (locked.rows[0]?.used_count ?? 0) > 0) return null;
      const inserted = await tx.execute<RedemptionRow>(sql`
        INSERT INTO campaign.participation_redemption (code_id, campaign_id, user_id, region, channel, state)
        VALUES (${input.code.codeId}, ${input.code.campaignId}, ${input.userId}, ${input.code.region},
                ${input.code.channel}, 'verified')
        ON CONFLICT (code_id, user_id) DO NOTHING
        RETURNING id, campaign_id, channel, state, session_id`);
      const row = inserted.rows[0];
      if (row === undefined) return null;
      await tx.execute(sql`
        UPDATE campaign.participation_code SET used_count = used_count + 1 WHERE id = ${input.code.codeId}`);
      return toRedemption(row);
    });
  }

  async openRedemption(userId: string, campaignId: string): Promise<Redemption | null> {
    const result = await this.db.execute<RedemptionRow>(sql`
      SELECT id, campaign_id, channel, state, session_id FROM campaign.participation_redemption
       WHERE user_id = ${userId} AND campaign_id::text = ${campaignId} AND state = 'verified'
       ORDER BY redeemed_at LIMIT 1`);
    const row = result.rows[0];
    return row === undefined ? null : toRedemption(row);
  }

  async attachSession(redemptionId: string, sessionId: string): Promise<void> {
    await this.db.execute(sql`
      UPDATE campaign.participation_redemption SET session_id = ${sessionId} WHERE id = ${redemptionId}`);
  }

  async completeForSession(sessionId: string): Promise<void> {
    await this.db.execute(sql`
      UPDATE campaign.participation_redemption SET state = 'completed', settled_at = now()
       WHERE session_id = ${sessionId} AND state = 'verified'`);
  }

  async voidRedemption(
    campaignId: string,
    redemptionId: string,
  ): Promise<"voided" | "not_found" | "completed"> {
    const result = await this.db.execute<{ state: RedemptionState }>(sql`
      SELECT state FROM campaign.participation_redemption
       WHERE id::text = ${redemptionId} AND campaign_id::text = ${campaignId}`);
    const state = result.rows[0]?.state;
    if (state === undefined) return "not_found";
    if (state === "completed") return "completed";
    await this.db.execute(sql`
      UPDATE campaign.participation_redemption SET state = 'voided', settled_at = now()
       WHERE id::text = ${redemptionId} AND state = 'verified'`);
    return "voided";
  }
}
