import { desc, eq, sql } from "drizzle-orm";
import type { WalletHoldingHandover } from "@yourtal/contracts/reward/holding-handover";
import { holdingKindSchema } from "@yourtal/contracts/reward/reward-instrument";
import {
  holdingStateSchema,
  type LoyaltyAccountView,
} from "@yourtal/contracts/reward/wallet-holdings";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { HoldingsRepository, StoredCashEntry, StoredHolding } from "./holdings.repository";
import { listWalletHandovers } from "../handover/wallet-handover-view";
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

  async listLoyaltyAccounts(userId: string): Promise<LoyaltyAccountView[]> {
    const rows = await this.db.execute<{
      business_id: string;
      name: string;
      points_label: string;
      member_ref: string;
    }>(sql`
      SELECT a.business_id, p.name, p.points_label, a.member_ref
        FROM reward.loyalty_account a
        JOIN reward.loyalty_programme p ON p.id = a.programme_id
       WHERE a.user_id = ${userId}`);
    return rows.rows.map((row) => ({
      businessId: row.business_id,
      programme: row.name,
      pointsLabel: row.points_label,
      memberRef: row.member_ref,
    }));
  }

  listHandovers(userId: string): Promise<Map<string, WalletHoldingHandover>> {
    return listWalletHandovers(this.db, userId);
  }
}
