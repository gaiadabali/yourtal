import { asc, eq, sql } from "drizzle-orm";
import { isCurrency } from "@yourtal/contracts/money/currency";
import { handoverMethodsSchema } from "@yourtal/contracts/reward/handover-method";
import { basketLineKindSchema } from "@yourtal/contracts/reward/reward-instrument";
import { regionSchema } from "@yourtal/contracts/region";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type {
  LinkedCompetition,
  BasketReplacement,
  BasketRepository,
  StoredBasket,
  StoredCashPool,
} from "./basket.repository";
import { basketLines, campaignBaskets } from "./reward.table";

export class DrizzleBasketRepository implements BasketRepository {
  constructor(private readonly db: AppDb) {}

  /** Business draws only: GOD's draw enters members by state, never through a basket (WP5-T3). */
  async competitionsByIds(ids: readonly string[]): Promise<readonly LinkedCompetition[]> {
    if (ids.length === 0) return [];
    const found = await this.db.execute<{
      id: string;
      business_id: string;
      region: string;
      state: string;
      closes_at: Date;
    }>(sql`SELECT id, business_id::text AS business_id, region, state, closes_at
             FROM competition.competition WHERE promoter = 'business' AND id IN (${sql.join(
               ids.map((id) => sql`${id}::uuid`),
               sql`, `,
             )})`);
    return found.rows.map((row) => ({
      id: row.id,
      businessId: row.business_id,
      region: regionSchema.parse(row.region),
      state: row.state === "drawn" || row.state === "cancelled" ? row.state : "open",
      closesAt: new Date(row.closes_at),
    }));
  }

  async find(campaignId: string): Promise<StoredBasket | null> {
    const [pool] = await this.db
      .select()
      .from(campaignBaskets)
      .where(eq(campaignBaskets.campaignId, campaignId))
      .limit(1);
    if (pool === undefined) return null;
    const lines = await this.db
      .select()
      .from(basketLines)
      .where(eq(basketLines.campaignId, campaignId))
      .orderBy(asc(basketLines.lineNo));
    return toDomain(pool, lines);
  }

  async replace(
    input: BasketReplacement,
  ): Promise<StoredBasket | "campaign_not_draft" | "deposit_paid"> {
    const cash = {
      cashCurrency: input.cash?.currency ?? null,
      cashDepositMinor: input.cash?.depositMinor ?? 0,
      cashPerViewerMinor: input.cash?.perViewerMinor ?? 0,
      cashThresholdCorrect: input.cash?.thresholdCorrect ?? null,
      updatedAt: new Date(),
    };
    const written = await this.db.transaction(async (tx) => {
      // The campaign row stays locked until commit, so a submit waits for this write.
      const state = await tx.execute<{ lifecycle_state: string }>(
        sql`SELECT lifecycle_state FROM campaign.campaigns WHERE id = ${input.campaignId} FOR UPDATE`,
      );
      if (state.rows[0]?.lifecycle_state !== "draft") return "campaign_not_draft" as const;
      // docs/16 AA2: a paid deposit fixes the cash terms; lines may still change.
      const paid = await tx.execute<{
        cash_currency: string | null;
        cash_deposit_minor: string;
        cash_per_viewer_minor: string;
        cash_threshold_correct: number | null;
      }>(
        sql`SELECT cash_currency, cash_deposit_minor, cash_per_viewer_minor, cash_threshold_correct
              FROM reward.campaign_basket WHERE campaign_id = ${input.campaignId} AND deposit_paid_at IS NOT NULL`,
      );
      const locked = paid.rows[0];
      if (
        locked !== undefined &&
        (locked.cash_currency !== cash.cashCurrency ||
          Number(locked.cash_deposit_minor) !== cash.cashDepositMinor ||
          Number(locked.cash_per_viewer_minor) !== cash.cashPerViewerMinor ||
          locked.cash_threshold_correct !== cash.cashThresholdCorrect)
      ) {
        return "deposit_paid" as const;
      }
      // Paid and refunded counters are not in `set`: a replacement never rewrites them.
      await tx
        .insert(campaignBaskets)
        .values({
          campaignId: input.campaignId,
          region: input.region,
          cashPaidMinor: 0,
          cashRefundedMinor: 0,
          cashSimulated: true,
          ...cash,
        })
        .onConflictDoUpdate({ target: campaignBaskets.campaignId, set: cash });
      await tx.delete(basketLines).where(eq(basketLines.campaignId, input.campaignId));
      if (input.lines.length > 0) {
        await tx.insert(basketLines).values(
          input.lines.map((line) => ({
            campaignId: input.campaignId,
            region: input.region,
            issuedUnits: 0,
            ...line,
            handoverMethods: [...line.handoverMethods],
          })),
        );
      }
      return true;
    });
    if (written !== true) return written;
    const stored = await this.find(input.campaignId);
    if (stored === null) throw new Error("reward.campaign_basket row missing after replace");
    return stored;
  }
}

function toDomain(
  pool: typeof campaignBaskets.$inferSelect,
  lines: readonly (typeof basketLines.$inferSelect)[],
): StoredBasket {
  const currency = pool.cashCurrency;
  const cash: StoredCashPool | null =
    currency !== null && isCurrency(currency) && pool.cashDepositMinor > 0
      ? {
          currency,
          depositMinor: pool.cashDepositMinor,
          perViewerMinor: pool.cashPerViewerMinor,
          thresholdCorrect: pool.cashThresholdCorrect,
          paidMinor: pool.cashPaidMinor,
          refundedMinor: pool.cashRefundedMinor,
        }
      : null;
  return {
    campaignId: pool.campaignId,
    region: regionSchema.parse(pool.region),
    cash,
    lines: lines.map((line) => ({
      lineNo: line.lineNo,
      kind: basketLineKindSchema.parse(line.kind),
      title: line.title,
      unitsPerViewer: line.unitsPerViewer,
      thresholdCorrect: line.thresholdCorrect,
      maxUnits: line.maxUnits,
      issuedUnits: line.issuedUnits,
      listingId: line.listingId,
      competitionId: line.competitionId,
      validDays: line.validDays,
      // Rows written before the column existed read as the counter.
      handoverMethods: handoverMethodsSchema.catch(["counter"]).parse(line.handoverMethods),
      pointsLabel: line.pointsLabel,
    })),
  };
}
