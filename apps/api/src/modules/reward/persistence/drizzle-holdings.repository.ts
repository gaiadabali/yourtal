import { desc, eq } from "drizzle-orm";
import { holdingKindSchema } from "@yourtal/contracts/reward/reward-instrument";
import { holdingStateSchema } from "@yourtal/contracts/reward/wallet-holdings";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { HoldingsRepository, StoredCashEntry, StoredHolding } from "./holdings.repository";
import { cashSimEntries, holdings } from "./reward.table";

export class DrizzleHoldingsRepository implements HoldingsRepository {
  constructor(private readonly db: AppDb) {}

  async listHoldings(userId: string, limit: number): Promise<StoredHolding[]> {
    const rows = await this.db
      .select()
      .from(holdings)
      .where(eq(holdings.userId, userId))
      .orderBy(desc(holdings.earnedAt))
      .limit(limit);
    return rows.map((row) => ({
      id: row.id,
      kind: holdingKindSchema.parse(row.kind),
      campaignId: row.campaignId,
      businessId: row.businessId,
      title: row.title,
      quantity: row.quantity,
      state: holdingStateSchema.parse(row.state),
      earnedAt: row.earnedAt,
      expiresAt: row.expiresAt,
    }));
  }

  async listCashEntries(userId: string): Promise<StoredCashEntry[]> {
    return this.db
      .select({
        currency: cashSimEntries.currency,
        amountMinor: cashSimEntries.amountMinor,
        availableAt: cashSimEntries.availableAt,
      })
      .from(cashSimEntries)
      .where(eq(cashSimEntries.userId, userId));
  }
}
