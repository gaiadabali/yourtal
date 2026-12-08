import { Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { regionSchema } from "@yourtal/contracts/region";
import { rewardCashOf, type RewardCash } from "@yourtal/contracts/reward/reward-cash";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

/**
 * What cash a viewer may expect from each campaign's basket (docs/16 X, AA): read from the
 * `reward` schema's cash pool, the same way `campaign.reward_config` is read for points.
 * A campaign with no funded cash pool is simply absent from the map.
 */
export interface CampaignCashRewardReader {
  cashRewardsFor(campaignIds: readonly string[]): Promise<ReadonlyMap<string, RewardCash>>;
}

export const CAMPAIGN_CASH_REWARD_READER = Symbol("CAMPAIGN_CASH_REWARD_READER");

// A type alias, not an interface: drizzle's execute<T> needs an index-signature-compatible row.
type PoolRow = {
  campaign_id: string;
  region: string;
  cash_currency: string | null;
  cash_deposit_minor: string;
  cash_per_viewer_minor: string;
  cash_paid_minor: string;
  cash_refunded_minor: string;
  funded: boolean;
};

/** Off (empty answers) unless the cash simulation is on, so no cash is promised where none can pay. */
export class DrizzleCampaignCashRewardReader implements CampaignCashRewardReader {
  constructor(
    private readonly db: AppDb,
    private readonly enabled: boolean,
  ) {}

  async cashRewardsFor(campaignIds: readonly string[]): Promise<ReadonlyMap<string, RewardCash>> {
    if (!this.enabled || campaignIds.length === 0) return new Map();
    const result = await this.db.execute<PoolRow>(sql`
      SELECT campaign_id::text AS campaign_id, region, cash_currency, cash_deposit_minor,
             cash_per_viewer_minor, cash_paid_minor, cash_refunded_minor,
             (deposit_paid_at IS NOT NULL AND settled_at IS NULL) AS funded
        FROM reward.campaign_basket
       WHERE cash_per_viewer_minor > 0
         AND campaign_id IN (${sql.join(
           campaignIds.map((id) => sql`${id}`),
           sql`, `,
         )})
    `);
    const found = new Map<string, RewardCash>();
    for (const row of result.rows) {
      const region = regionSchema.safeParse(row.region);
      if (!region.success) continue;
      const cash = rewardCashOf(
        {
          currency: row.cash_currency,
          depositMinor: Number(row.cash_deposit_minor),
          perViewerMinor: Number(row.cash_per_viewer_minor),
          paidMinor: Number(row.cash_paid_minor),
          refundedMinor: Number(row.cash_refunded_minor),
          funded: row.funded,
        },
        region.data,
      );
      if (cash !== null) found.set(row.campaign_id, cash);
    }
    return found;
  }
}

const logger = new Logger("CampaignCashReward");

/**
 * Adds `rewardCash` to the campaigns or feed items that have a funded cash pool; the rest are
 * left exactly as they were. Cash is an extra line on a card, so an unreadable pool leaves
 * every item untouched rather than failing the read.
 */
export async function attachRewardCash<T extends object>(
  items: readonly T[],
  idOf: (item: T) => string,
  reader: CampaignCashRewardReader | undefined,
): Promise<readonly T[]> {
  if (reader === undefined || items.length === 0) return items;
  try {
    const cash = await reader.cashRewardsFor(items.map(idOf));
    if (cash.size === 0) return items;
    return items.map((item) => {
      const rewardCash = cash.get(idOf(item));
      return rewardCash === undefined ? item : { ...item, rewardCash };
    });
  } catch (error) {
    logger.warn(`cash reward read failed: ${error instanceof Error ? error.message : "unknown"}`);
    return items;
  }
}
