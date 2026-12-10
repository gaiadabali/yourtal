import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import {
  daysLeft,
  nextClaimStep,
  type PrizeClaimAction,
  type PrizeClaimStep,
  type PrizeVault,
  type VaultPrize,
} from "@yourtal/contracts/reward/prize-vault";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";

type PrizeRow = {
  id: string;
  user_id: string;
  region: string;
  title: string;
  business_name: string | null;
  claim_step: PrizeClaimStep | null;
  state: VaultPrize["state"];
  earned_at: Date;
  expires_at: Date | null;
  demo_draw: boolean;
};

/**
 * The prize vault (docs/16 AA6): a member's prizes with their claim steps
 * and claim-by dates. A prize not claimed by its date lapses (on read); one
 * the business has handed over is marked received by the member and is then
 * used. Each step is a `reward.holding_event` for the wallet's history.
 */
@Injectable()
export class PrizeVaultService {
  constructor(@Inject(CAMPAIGN_DB) private readonly db: AppDb) {}

  async list(userId: string, now: Date = new Date()): Promise<PrizeVault> {
    await this.lapseDue(userId, now);
    const rows = await this.rows(userId, null);
    return { prizes: rows.map((row) => toPrize(row, now)) };
  }

  async claim(
    userId: string,
    holdingId: string,
    action: PrizeClaimAction["action"],
    now: Date = new Date(),
  ): Promise<VaultPrize | "prize_not_found" | "step_not_allowed"> {
    await this.lapseDue(userId, now);
    const [row] = await this.rows(userId, holdingId);
    if (row === undefined) return "prize_not_found";
    const step = row.claim_step ?? "to_claim";
    const next = row.state === "ready" ? nextClaimStep(step, action) : null;
    if (next === null) return "step_not_allowed";
    const done = next === "received";
    const updated = await this.db.transaction(async (tx) => {
      const moved = await tx.execute(sql`
        UPDATE reward.holding SET claim_step = ${next}, state = ${done ? "used" : "ready"}
         WHERE id = ${holdingId} AND user_id = ${userId} AND coalesce(claim_step, 'to_claim') = ${step}
           AND state = 'ready'`);
      if ((moved.rowCount ?? 0) === 0) return false;
      // WP3-T5: a post or email claim on this prize is settled by the member's own confirmation too.
      if (done) {
        await tx.execute(sql`
          UPDATE reward.holding_claim SET state = 'received', sent_at = coalesce(sent_at, now()),
                 received_at = now()
           WHERE holding_id = ${holdingId} AND state IN ('requested', 'sent')`);
      }
      await tx.execute(sql`
        INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
        VALUES (${userId}, ${row.region}, 'prize', ${holdingId}, ${row.title}, 1,
                ${done ? "claimed" : "claim_started"}, ${`prize-${next}:${holdingId}`})
        ON CONFLICT (external_ref) DO NOTHING`);
      return true;
    });
    if (!updated) return "step_not_allowed";
    return toPrize({ ...row, claim_step: next, state: done ? "used" : "ready" }, now);
  }

  private async lapseDue(userId: string, now: Date): Promise<void> {
    const lapsed = await this.db.execute<{ id: string; region: string; title: string }>(sql`
      UPDATE reward.holding SET state = 'expired'
       WHERE user_id = ${userId} AND kind = 'prize' AND state = 'ready' AND claim_step = 'to_claim'
         AND expires_at IS NOT NULL AND expires_at <= ${now}
      RETURNING id, region, title`);
    for (const row of lapsed.rows) {
      await this.db.execute(sql`
        INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
        VALUES (${userId}, ${row.region}, 'prize', ${row.id}, ${row.title}, 1, 'expired', ${`prize-expired:${row.id}`})
        ON CONFLICT (external_ref) DO NOTHING`);
    }
  }

  private async rows(userId: string, holdingId: string | null): Promise<PrizeRow[]> {
    const result = await this.db.execute<PrizeRow>(sql`
      SELECT h.id, h.user_id, h.region, h.title, b.display_name AS business_name, h.claim_step, h.state,
             h.earned_at, h.expires_at, coalesce(c.mode = 'staging_simulation', false) AS demo_draw
        FROM reward.holding h LEFT JOIN business.business_accounts b ON b.id::text = h.business_id
        LEFT JOIN competition.competition c ON h.external_ref = 'competition-prize:' || c.id::text
       WHERE h.user_id = ${userId} AND h.kind = 'prize'
         ${holdingId === null ? sql`` : sql`AND h.id = ${holdingId}`}
       ORDER BY h.earned_at DESC LIMIT 200`);
    return result.rows;
  }
}

function toPrize(row: PrizeRow, now: Date): VaultPrize {
  const claimBy = row.expires_at === null ? null : new Date(row.expires_at);
  return {
    holdingId: row.id,
    title: row.title,
    ...(row.business_name === null ? {} : { businessName: row.business_name }),
    step: row.claim_step ?? "to_claim",
    state: row.state,
    earnedAt: new Date(row.earned_at).toISOString(),
    claimBy: claimBy === null ? null : claimBy.toISOString(),
    daysLeft: daysLeft(claimBy, now.getTime()),
    simulated: row.demo_draw,
  };
}
