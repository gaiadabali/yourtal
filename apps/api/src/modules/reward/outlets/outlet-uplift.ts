import { sql } from "drizzle-orm";
import type { Region } from "@yourtal/contracts/region";
import type { SqlRunner } from "../cash/cash-book";

/**
 * AA4 / OD-6 (WP2-T4): the "up to $2" uplift is paid from a business's campaign budget, as the
 * uplift line of a campaign's pool. A business may run several campaigns; the one ENDING SOONEST
 * pays first (so the least is refunded), then the next, so a spend can draw across them.
 * A campaign is a source while it is live, funded (deposit paid), not settled, and has uplift left.
 */
export interface UpliftSource {
  readonly campaignId: string;
  readonly leftMinor: number;
}

type SourceRow = { campaign_id: string; left_minor: string };

/**
 * The business's live uplift lines, soonest-ending first. With `lock` the rows are taken
 * `FOR UPDATE`, always in this same order, so concurrent captures queue instead of deadlocking
 * and the end-of-campaign refund (which locks the same row) either lands first or finds nothing.
 */
export async function upliftSources(
  db: SqlRunner,
  query: { businessId: string; region: Region; currency: string; now: Date },
  lock = false,
): Promise<UpliftSource[]> {
  const rows = await db.execute<SourceRow>(sql`
    SELECT b.campaign_id,
           (b.uplift_deposit_minor - b.uplift_spent_minor - b.uplift_refunded_minor) AS left_minor
      FROM reward.campaign_basket b JOIN campaign.campaigns c ON c.id = b.campaign_id
     WHERE c.business_id::text = ${query.businessId}
       AND b.region = ${query.region} AND b.cash_currency = ${query.currency}
       AND b.deposit_paid_at IS NOT NULL AND b.settled_at IS NULL
       AND c.lifecycle_state = 'live' AND (c.ends_at IS NULL OR c.ends_at > ${query.now})
       AND b.uplift_deposit_minor - b.uplift_spent_minor - b.uplift_refunded_minor > 0
     ORDER BY c.ends_at ASC NULLS LAST, b.campaign_id
     ${lock ? sql`FOR UPDATE OF b` : sql``}`);
  return rows.rows.map((row) => ({
    campaignId: row.campaign_id,
    leftMinor: Number(row.left_minor),
  }));
}

export const totalLeft = (sources: readonly UpliftSource[]): number =>
  sources.reduce((total, source) => total + source.leftMinor, 0);

/**
 * Takes up to `wantedMinor` from locked sources in order: bumps each campaign's spent counter and
 * writes one `uplift` pool event per campaign (`uplift:<spend>:<campaign>` is unique, so a replay
 * writes nothing twice). Returns what was drawn and the campaign that paid first.
 */
export async function drawUplift(
  tx: SqlRunner,
  sources: readonly UpliftSource[],
  draw: { spendId: string; region: Region; currency: string; wantedMinor: number },
): Promise<{ drawnMinor: number; firstCampaignId: string | null }> {
  let remaining = draw.wantedMinor;
  let first: string | null = null;
  for (const source of sources) {
    if (remaining <= 0) break;
    const take = Math.min(source.leftMinor, remaining);
    if (take <= 0) continue;
    await tx.execute(sql`UPDATE reward.campaign_basket
                            SET uplift_spent_minor = uplift_spent_minor + ${take}, updated_at = now()
                          WHERE campaign_id = ${source.campaignId}`);
    await tx.execute(sql`
      INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, external_ref)
      VALUES (${source.campaignId}, ${draw.region}, ${draw.currency}, 'uplift', ${take},
              ${`uplift:${draw.spendId}:${source.campaignId}`})`);
    first ??= source.campaignId;
    remaining -= take;
  }
  return { drawnMinor: draw.wantedMinor - remaining, firstCampaignId: first };
}
