import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { BroadcastMedium, ParticipationChannel } from "@yourtal/contracts/participation";
import type { AppDb } from "../persistence/drizzle-client";

/**
 * WP5-T5: one code batch on a campaign with `redeemed` redemptions (one code, a different member
 * each) and `voided` more that were voided. A shared code, so any number of members fit one row.
 */
export async function seedChannelBatch(
  db: AppDb,
  args: {
    readonly campaignId: string;
    readonly channel: Exclude<ParticipationChannel, "online">;
    readonly medium?: BroadcastMedium;
    readonly redeemed: number;
    readonly voided?: number;
  },
): Promise<void> {
  const batchId = randomUUID();
  const codeId = randomUUID();
  await db.execute(sql`
    INSERT INTO campaign.participation_code_batch
      (id, campaign_id, region, channel, kind, code_count, label, medium, created_by)
    VALUES (${batchId}, ${args.campaignId}, 'AU', ${args.channel}, 'per_member', 1, '',
            ${args.medium ?? null}, 'seed')
  `);
  await db.execute(sql`
    INSERT INTO campaign.participation_code (id, batch_id, campaign_id, region, code_hash)
    VALUES (${codeId}, ${batchId}, ${args.campaignId}, 'AU',
            ${randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "")})
  `);
  const states = [
    ...Array.from({ length: args.redeemed }, () => "verified"),
    ...Array.from({ length: args.voided ?? 0 }, () => "voided"),
  ];
  for (const state of states) {
    await db.execute(sql`
      INSERT INTO campaign.participation_redemption
        (code_id, campaign_id, user_id, region, channel, state)
      VALUES (${codeId}, ${args.campaignId}, ${randomUUID()}, 'AU', ${args.channel}, ${state})
    `);
  }
}
