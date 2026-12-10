import { sql } from "drizzle-orm";
import {
  toBusinessFacingMember,
  type Avatar,
  type AvatarContact,
} from "@yourtal/contracts/avatar/avatar";
import type { ClaimMethod, HoldingClaimView } from "@yourtal/contracts/reward/holding-handover";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { AvatarPerson, AvatarService } from "../../avatar/avatar.service";
import {
  loadHolding,
  settleHolding,
  type HoldingRow,
  type Runner,
  type Tx,
} from "./handover-facts";
import {
  checkClaim,
  checkReceived,
  isHandoverKind,
  prizeWithBusinessRef,
  useOutcome,
  type HandoverRefusal,
} from "./handover-rules";

export type ClaimError =
  | "holding_not_found"
  | HandoverRefusal
  | "avatar_email_needed"
  | "avatar_po_box_needed"
  | "claim_not_found";

type ClaimRow = {
  holding_id: string;
  method: ClaimMethod;
  state: HoldingClaimView["state"];
  address_is_demo: boolean;
  created_at: Date;
  sent_at: Date | null;
  received_at: Date | null;
};

const iso = (value: Date | null): string | null =>
  value === null ? null : new Date(value).toISOString();

export function claimViewOf(row: ClaimRow): HoldingClaimView {
  return {
    holdingId: row.holding_id,
    method: row.method,
    state: row.state,
    demoAddress: row.address_is_demo,
    createdAt: new Date(row.created_at).toISOString(),
    sentAt: iso(row.sent_at),
    receivedAt: iso(row.received_at),
  };
}

export const CLAIM_COLUMNS = sql`holding_id, method, state, address_is_demo, created_at, sent_at,
  received_at`;

/** The avatar slot a claim by this method delivers to, and the refusal when it is empty. */
function slotFor(avatar: Avatar, method: ClaimMethod): AvatarContact {
  return method === "email" ? avatar.email : avatar.poBox;
}

/**
 * WP3-T5: a member claims a freebie, gift or prize by post or email, and later confirms it
 * arrived. The business is told only what `toBusinessFacingMember` allows: the avatar's name and
 * any real avatar handle. A demo P.O. Box is held back (null) and the claim is flagged, so the
 * business sees there is nothing to post.
 */
export class HoldingClaims {
  constructor(
    private readonly db: AppDb,
    private readonly avatars: Pick<AvatarService, "view">,
  ) {}

  async claim(
    person: AvatarPerson,
    holdingId: string,
    method: ClaimMethod,
    now: Date = new Date(),
  ): Promise<HoldingClaimView | ClaimError> {
    const first = await loadHolding(this.db, { id: holdingId, userId: person.userId });
    if (first === null) return "holding_not_found";
    const early = checkClaim(first, method, first.claim, now);
    if (early !== null) return early;

    const avatar = await this.avatars.view(person);
    const slot = slotFor(avatar, method);
    if (slot.state !== "issued") {
      return method === "email" ? "avatar_email_needed" : "avatar_po_box_needed";
    }
    // The only thing a business is ever given about the member.
    const snapshot = toBusinessFacingMember(avatar);
    const demoAddress = method === "post" && slot.simulated;

    return this.db.transaction(async (tx) => {
      const holding = await loadHolding(tx, { id: holdingId, userId: person.userId }, true);
      if (holding === null) return "holding_not_found";
      const refused = checkClaim(holding, method, holding.claim, now);
      if (refused !== null) return refused;
      if (!isHandoverKind(holding.kind)) return "holding_not_open";
      // A code already shown at the counter is dead the moment the item goes by post or email.
      await tx.execute(sql`
        UPDATE reward.holding_pickup SET state = 'cancelled'
         WHERE holding_id = ${holding.id} AND state = 'issued'`);
      // The row is keyed on the holding, so a claim that was cancelled earlier is reopened.
      const written = await tx.execute<ClaimRow>(sql`
        INSERT INTO reward.holding_claim (holding_id, user_id, region, business_id, method, avatar_snapshot, address_is_demo)
        VALUES (${holding.id}, ${holding.userId}, ${holding.region}, ${holding.businessId}, ${method},
                ${JSON.stringify(snapshot)}::jsonb, ${demoAddress})
        ON CONFLICT (holding_id) DO UPDATE
           SET method = EXCLUDED.method, avatar_snapshot = EXCLUDED.avatar_snapshot,
               address_is_demo = EXCLUDED.address_is_demo, state = 'requested',
               sent_at = NULL, received_at = NULL, created_at = now()
         WHERE reward.holding_claim.state = 'cancelled'
        RETURNING ${CLAIM_COLUMNS}`);
      const row = written.rows[0];
      if (row === undefined) return "already_claimed";
      if (holding.kind === "prize") await this.startPrizeClaim(tx, holding);
      return claimViewOf(row);
    });
  }

  /** The member confirms it arrived; only from `sent`. A repeat answers the same view. */
  async received(
    userId: string,
    holdingId: string,
    now: Date = new Date(),
  ): Promise<HoldingClaimView | ClaimError> {
    return this.db.transaction(async (tx) => {
      const holding = await loadHolding(tx, { id: holdingId, userId }, true);
      if (holding === null) return "holding_not_found";
      const claim = await this.ownClaim(tx, holding.id);
      if (claim === null || claim.state === "cancelled") return "claim_not_found";
      if (claim.state === "received") return claimViewOf(claim);
      const refused = checkReceived(claim.state);
      if (refused !== null) return refused;
      if (!isHandoverKind(holding.kind)) return "holding_not_open";
      const settled = await tx.execute<ClaimRow>(sql`
        UPDATE reward.holding_claim SET state = 'received', received_at = ${now}
         WHERE holding_id = ${holding.id} AND state = 'sent'
        RETURNING ${CLAIM_COLUMNS}`);
      const row = settled.rows[0];
      if (row === undefined) return "claim_not_sent";
      await settleHolding(tx, holding, useOutcome(holding.kind, holding.id));
      return claimViewOf(row);
    });
  }

  private async ownClaim(db: Runner, holdingId: string): Promise<ClaimRow | null> {
    const found = await db.execute<ClaimRow>(
      sql`SELECT ${CLAIM_COLUMNS} FROM reward.holding_claim WHERE holding_id = ${holdingId} FOR UPDATE`,
    );
    return found.rows[0] ?? null;
  }

  /** The vault's second step, taken for the member: `confirm_details`, same history reference. */
  private async startPrizeClaim(tx: Tx, holding: HoldingRow): Promise<void> {
    const moved = await tx.execute(sql`
      UPDATE reward.holding SET claim_step = 'with_business'
       WHERE id = ${holding.id} AND state = 'ready' AND coalesce(claim_step, 'to_claim') = 'to_claim'`);
    if ((moved.rowCount ?? 0) === 0) return;
    await tx.execute(sql`
      INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event, external_ref)
      VALUES (${holding.userId}, ${holding.region}, 'prize', ${holding.id}, ${holding.title}, 1,
              'claim_started', ${prizeWithBusinessRef(holding.id)})
      ON CONFLICT (external_ref) DO NOTHING`);
  }
}
