import { sql } from "drizzle-orm";
import type { HoldingClaimState } from "@yourtal/contracts/reward/holding-handover";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { HoldingFacts, UseOutcome } from "./handover-rules";

export type Tx = Parameters<Parameters<AppDb["transaction"]>[0]>[0];
export type Runner = Pick<AppDb, "execute">;

export interface HoldingRow extends HoldingFacts {
  readonly userId: string;
  readonly region: string;
  readonly businessId: string;
  readonly title: string;
  readonly quantity: number;
  readonly claim: HoldingClaimState | null;
}

type Raw = {
  id: string;
  user_id: string;
  region: string;
  kind: string;
  state: string;
  expires_at: Date | null;
  external_ref: string;
  campaign_id: string | null;
  line_no: number | null;
  business_id: string;
  title: string;
  quantity: string;
  claim_step: string | null;
  basket_methods: string[] | null;
  competition_methods: string[] | null;
  claim_state: HoldingClaimState | null;
};

/**
 * One holding with the business's chosen ways (basket line or competition) and its claim state.
 * `lock` takes the holding row for the rest of the transaction, so a pickup, a claim and a
 * capture of the same item queue up instead of racing.
 */
export async function loadHolding(
  db: Runner,
  where: { readonly id: string; readonly userId?: string },
  lock = false,
): Promise<HoldingRow | null> {
  const found = await db.execute<Raw>(sql`
    SELECT h.id, h.user_id, h.region, h.kind, h.state, h.expires_at, h.external_ref, h.campaign_id,
           h.line_no, h.business_id, h.title, h.quantity::text AS quantity, h.claim_step,
           bl.handover_methods AS basket_methods, c.prize_handover_methods AS competition_methods,
           hc.state AS claim_state
      FROM reward.holding h
      LEFT JOIN reward.basket_line bl ON bl.campaign_id = h.campaign_id AND bl.line_no = h.line_no
      LEFT JOIN competition.competition c ON h.external_ref = 'competition-prize:' || c.id::text
      LEFT JOIN reward.holding_claim hc ON hc.holding_id = h.id
     WHERE h.id = ${where.id} ${where.userId === undefined ? sql`` : sql`AND h.user_id = ${where.userId}`}
     ${lock ? sql`FOR UPDATE OF h` : sql``}`);
  const row = found.rows[0];
  if (row === undefined) return null;
  return {
    id: row.id,
    userId: row.user_id,
    region: row.region,
    kind: row.kind,
    state: row.state,
    expiresAt: row.expires_at === null ? null : new Date(row.expires_at),
    externalRef: row.external_ref,
    campaignId: row.campaign_id,
    lineNo: row.line_no,
    businessId: row.business_id,
    title: row.title,
    quantity: Number(row.quantity),
    claimStep: row.claim_step,
    basketMethods: row.basket_methods,
    competitionMethods: row.competition_methods,
    claim: row.claim_state,
  };
}

/** The item is used up (or a prize received) and the history line is written, once. */
export async function settleHolding(
  tx: Tx,
  holding: Pick<HoldingRow, "id" | "userId" | "region" | "title" | "quantity" | "kind">,
  outcome: UseOutcome,
): Promise<void> {
  await tx.execute(
    outcome.prizeStep === null
      ? sql`UPDATE reward.holding SET state = 'used' WHERE id = ${holding.id} AND state = 'ready'`
      : sql`UPDATE reward.holding SET state = 'used', claim_step = ${outcome.prizeStep}
             WHERE id = ${holding.id} AND state = 'ready'`,
  );
  await tx.execute(sql`
    INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
    VALUES (${holding.userId}, ${holding.region}, ${holding.kind}, ${holding.id}, ${holding.title},
            ${holding.quantity}, ${outcome.event}, ${outcome.eventRef})
    ON CONFLICT (external_ref) DO NOTHING`);
}
