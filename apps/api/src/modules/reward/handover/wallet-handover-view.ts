import { sql } from "drizzle-orm";
import type {
  HoldingClaimState,
  WalletHoldingHandover,
} from "@yourtal/contracts/reward/holding-handover";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { claimViewOf } from "./holding-claims";
import { allowedMethods } from "./handover-rules";

type Row = {
  id: string;
  external_ref: string;
  campaign_id: string | null;
  line_no: number | null;
  basket_methods: string[] | null;
  competition_methods: string[] | null;
  claim_method: "post" | "email" | null;
  claim_state: HoldingClaimState | null;
  address_is_demo: boolean | null;
  claim_created_at: Date | null;
  sent_at: Date | null;
  received_at: Date | null;
};

/**
 * The `handover` block of `GET /api/wallet/holdings`: for each freebie, gift and prize the member
 * holds, the ways its business allows and the claim so far (a cancelled claim reads as none).
 */
export async function listWalletHandovers(
  db: Pick<AppDb, "execute">,
  userId: string,
): Promise<Map<string, WalletHoldingHandover>> {
  const found = await db.execute<Row>(sql`
    SELECT h.id, h.external_ref, h.campaign_id, h.line_no, bl.handover_methods AS basket_methods,
           c.prize_handover_methods AS competition_methods, hc.method AS claim_method,
           hc.state AS claim_state, hc.address_is_demo, hc.created_at AS claim_created_at,
           hc.sent_at, hc.received_at
      FROM reward.holding h
      LEFT JOIN reward.basket_line bl ON bl.campaign_id = h.campaign_id AND bl.line_no = h.line_no
      LEFT JOIN competition.competition c ON h.external_ref = 'competition-prize:' || c.id::text
      LEFT JOIN reward.holding_claim hc ON hc.holding_id = h.id AND hc.state <> 'cancelled'
     WHERE h.user_id = ${userId} AND h.kind IN ('freebie', 'instant_gift', 'prize')`);
  return new Map(
    found.rows.map((row) => {
      const claim =
        row.claim_method === null ||
        row.claim_state === null ||
        row.claim_created_at === null ||
        row.address_is_demo === null
          ? null
          : claimViewOf({
              holding_id: row.id,
              method: row.claim_method,
              state: row.claim_state,
              address_is_demo: row.address_is_demo,
              created_at: row.claim_created_at,
              sent_at: row.sent_at,
              received_at: row.received_at,
            });
      return [
        row.id,
        {
          methods: [
            ...allowedMethods({
              externalRef: row.external_ref,
              campaignId: row.campaign_id,
              lineNo: row.line_no,
              basketMethods: row.basket_methods,
              competitionMethods: row.competition_methods,
            }),
          ],
          claim,
        },
      ];
    }),
  );
}
