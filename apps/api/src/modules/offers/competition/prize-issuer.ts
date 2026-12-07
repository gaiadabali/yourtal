import type { PoolClient } from "pg";
import { firstRow } from "../offers-db";

/**
 * Competition entries and prizes go into the wallet through the existing reward kinds
 * (`reward.holding`, docs/16 X: `competition_entry` and `prize`), never a store of their own.
 * The `external_ref` makes each issue idempotent. Overlap note: feat/wallet-complete builds the
 * prize vault on the same rows; these inserts only use columns that exist on main.
 */

export async function issueCompetitionEntryHolding(
  tx: PoolClient,
  input: {
    competitionId: string;
    entryId: string;
    userId: string;
    region: "AU" | "ID";
    businessId: string;
    title: string;
    expiresAt: Date;
  },
): Promise<void> {
  await tx.query(
    `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, expires_at, external_ref)
     VALUES ($1, $2, 'competition_entry', $3, $4, 1, $5, $6)
     ON CONFLICT (external_ref) DO NOTHING`,
    [
      input.userId,
      input.region,
      input.businessId,
      input.title.slice(0, 80),
      input.expiresAt,
      `competition-entry:${input.competitionId}:${input.entryId}`,
    ],
  );
}

/** An entry is spent at the draw (its expiry is "at the draw", X1). */
export async function retireEntryHoldings(tx: PoolClient, competitionId: string): Promise<void> {
  await tx.query(
    `UPDATE reward.holding SET state = 'used'
      WHERE kind = 'competition_entry' AND state = 'ready' AND external_ref LIKE $1`,
    [`competition-entry:${competitionId}:%`],
  );
}

/** The winner's prize, fulfilled by the business; the wallet's prize list is the vault. */
export async function issuePrizeHolding(
  tx: PoolClient,
  input: {
    competitionId: string;
    userId: string;
    region: "AU" | "ID";
    businessId: string;
    title: string;
    expiresAt: Date;
  },
): Promise<string> {
  const ref = `competition-prize:${input.competitionId}`;
  await tx.query(
    `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, expires_at, external_ref)
     VALUES ($1, $2, 'prize', $3, $4, 1, $5, $6)
     ON CONFLICT (external_ref) DO NOTHING`,
    [input.userId, input.region, input.businessId, input.title.slice(0, 80), input.expiresAt, ref],
  );
  const { rows } = await tx.query<{ id: string }>(
    `SELECT id FROM reward.holding WHERE external_ref = $1`,
    [ref],
  );
  return firstRow(rows, "prize holding").id;
}
