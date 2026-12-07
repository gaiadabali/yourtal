import { sql } from "drizzle-orm";
import type { CashEntryKind } from "@yourtal/contracts/reward/wallet-cash";
import { cashBalanceOf } from "@yourtal/contracts/reward/wallet-holdings";
import type { AppDb } from "../../../shared/persistence/drizzle-client";

/** Anything that runs SQL: the pool-backed handle or a transaction on it. */
export type SqlRunner = Pick<AppDb, "execute">;

/**
 * The simulated cash ledger's two primitives (docs/16 AA3-AA5). Every debit
 * takes the member's advisory lock first, reads the balance, and writes in
 * the same transaction, so two spends can never both pass the check.
 */
export async function lockMemberCash(tx: SqlRunner, userId: string): Promise<void> {
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${`reward-cash:${userId}`}))`);
}

export async function cashBalance(
  tx: SqlRunner,
  userId: string,
  nowMs: number = Date.now(),
): Promise<{ availableMinor: number; pendingMinor: number }> {
  const rows = await tx.execute<{ amount_minor: string; available_at: Date }>(
    sql`SELECT amount_minor, available_at FROM reward.cash_sim_entry WHERE user_id = ${userId}`,
  );
  return cashBalanceOf(
    rows.rows.map((row) => ({
      amountMinor: Number(row.amount_minor),
      availableAt: new Date(row.available_at).toISOString(),
    })),
    nowMs,
  );
}

export async function writeCashEntry(
  tx: SqlRunner,
  entry: {
    readonly userId: string;
    readonly region: string;
    readonly currency: string;
    /** Signed: positive for a credit kind, negative for a debit. */
    readonly amountMinor: number;
    readonly kind: CashEntryKind;
    readonly externalRef: string;
    readonly label?: string | null;
    readonly campaignId?: string | null;
  },
): Promise<boolean> {
  const inserted = await tx.execute(sql`
    INSERT INTO reward.cash_sim_entry (user_id, region, currency, amount_minor, kind, campaign_id, external_ref, label)
    VALUES (${entry.userId}, ${entry.region}, ${entry.currency}, ${entry.amountMinor}, ${entry.kind},
            ${entry.campaignId ?? null}, ${entry.externalRef}, ${entry.label?.slice(0, 120) ?? null})
    ON CONFLICT (external_ref) DO NOTHING`);
  return (inserted.rowCount ?? 0) > 0;
}
