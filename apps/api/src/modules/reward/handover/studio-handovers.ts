import { sql } from "drizzle-orm";
import { businessFacingMemberSchema } from "@yourtal/contracts/avatar/avatar";
import type {
  ClaimMethod,
  HoldingClaimState,
  StudioHandover,
  StudioHandoverTab,
} from "@yourtal/contracts/reward/holding-handover";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { ClaimSentNotices } from "./claim-sent-notices";
import { COMPETITION_PRIZE_PREFIX, isHandoverKind, sentTransition } from "./handover-rules";

export type StudioHandoverError = "handover_not_found" | "claim_not_open";

type Row = {
  holding_id: string;
  user_id: string;
  region: "AU" | "ID";
  method: ClaimMethod;
  state: HoldingClaimState;
  avatar_snapshot: unknown;
  address_is_demo: boolean;
  created_at: Date;
  sent_at: Date | null;
  received_at: Date | null;
  title: string;
  kind: string;
  quantity: string;
  external_ref: string;
};

const COLUMNS = sql`c.holding_id, c.user_id, c.region, c.method, c.state, c.avatar_snapshot,
  c.address_is_demo, c.created_at, c.sent_at, c.received_at, h.title, h.kind,
  h.quantity::text AS quantity, h.external_ref`;

const STATE_OF_TAB: Readonly<Record<StudioHandoverTab, HoldingClaimState>> = {
  to_send: "requested",
  sent: "sent",
  done: "received",
};

const LIMIT = 200;

const iso = (value: Date | null): string | null =>
  value === null ? null : new Date(value).toISOString();

/**
 * WP3-T5: the business's queue of post and email claims, its own only (`c.business_id`), prizes
 * from its competitions included. Every row names the member by avatar alone: the snapshot was
 * made by `toBusinessFacingMember` at claim time and is checked against the same schema here.
 * The member's id is read only to tell them it was sent (`tellMember`); `toStudioHandover` builds
 * the view field by field, so it never reaches the business, and no real email or address is read.
 */
export class StudioHandovers {
  constructor(
    private readonly db: AppDb,
    /** WP4-T5/T7: told once when a claim really moves to sent; absent in older wiring. */
    private readonly notices?: Pick<ClaimSentNotices, "notify">,
  ) {}

  async list(businessId: string, tab: StudioHandoverTab): Promise<StudioHandover[]> {
    const found = await this.db.execute<Row>(sql`
      SELECT ${COLUMNS} FROM reward.holding_claim c JOIN reward.holding h ON h.id = c.holding_id
       WHERE c.business_id = ${businessId} AND c.state = ${STATE_OF_TAB[tab]}
       ORDER BY ${tab === "to_send" ? sql`c.created_at ASC` : sql`c.created_at DESC`} LIMIT ${LIMIT}`);
    return found.rows.flatMap((row) => {
      const view = toStudioHandover(row);
      return view === null ? [] : [view];
    });
  }

  /** Requested to sent. A replay on a sent claim answers the same row; nothing else moves. */
  async markSent(
    businessId: string,
    holdingId: string,
    now: Date = new Date(),
  ): Promise<StudioHandover | StudioHandoverError> {
    const moved = await this.db.transaction(async (tx) => {
      const locked = await tx.execute<Row>(sql`
        SELECT ${COLUMNS} FROM reward.holding_claim c JOIN reward.holding h ON h.id = c.holding_id
         WHERE c.holding_id = ${holdingId} AND c.business_id = ${businessId} FOR UPDATE OF c`);
      const row = locked.rows[0];
      // Another business's holding is answered exactly like one that does not exist.
      if (row === undefined) return "handover_not_found";
      const next = sentTransition(row.state);
      if (next === "refuse") return "claim_not_open";
      let current = row;
      if (next === "mark") {
        await tx.execute(sql`
          UPDATE reward.holding_claim SET state = 'sent', sent_at = ${now}
           WHERE holding_id = ${holdingId} AND state = 'requested'`);
        current = { ...row, state: "sent", sent_at: now };
      }
      const view = toStudioHandover(current);
      return view === null ? "handover_not_found" : { view, row: current, marked: next === "mark" };
    });
    if (typeof moved === "string") return moved;
    // Only the move itself tells the member: a replay on a sent claim stays quiet.
    if (moved.marked) await this.tellMember(businessId, moved.row, now);
    return moved.view;
  }

  private async tellMember(businessId: string, row: Row, sentAt: Date): Promise<void> {
    if (this.notices === undefined) return;
    await this.notices.notify({
      userId: row.user_id,
      region: row.region,
      businessId,
      holdingId: row.holding_id,
      itemTitle: row.title,
      method: row.method,
      addressIsDemo: row.address_is_demo,
      sentAt,
    });
  }
}

function toStudioHandover(row: Row): StudioHandover | null {
  if (!isHandoverKind(row.kind)) return null;
  return {
    holdingId: row.holding_id,
    itemTitle: row.title,
    itemKind: row.kind,
    quantity: Number(row.quantity),
    source: row.external_ref.startsWith(COMPETITION_PRIZE_PREFIX) ? "competition" : "campaign",
    method: row.method,
    state: row.state,
    avatar: businessFacingMemberSchema.parse(row.avatar_snapshot),
    addressIsDemo: row.address_is_demo,
    requestedAt: new Date(row.created_at).toISOString(),
    sentAt: iso(row.sent_at),
    receivedAt: iso(row.received_at),
  };
}
