import { asc, eq } from "drizzle-orm";
import { isCurrency } from "@yourtal/contracts/money/currency";
import { basketLineKindSchema } from "@yourtal/contracts/reward/reward-instrument";
import { regionSchema } from "@yourtal/contracts/region";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type {
  BasketReplacement,
  BasketRepository,
  StoredBasket,
  StoredCashPool,
} from "./basket.repository";
import { basketLines, campaignBaskets } from "./reward.table";

export class DrizzleBasketRepository implements BasketRepository {
  constructor(private readonly db: AppDb) {}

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

  async replace(input: BasketReplacement): Promise<StoredBasket> {
    const cash = {
      cashCurrency: input.cash?.currency ?? null,
      cashDepositMinor: input.cash?.depositMinor ?? 0,
      cashPerViewerMinor: input.cash?.perViewerMinor ?? 0,
      cashThresholdCorrect: input.cash?.thresholdCorrect ?? null,
      updatedAt: new Date(),
    };
    await this.db.transaction(async (tx) => {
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
          })),
        );
      }
    });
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
      validDays: line.validDays,
    })),
  };
}
