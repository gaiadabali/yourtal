import { sql } from "drizzle-orm";
import {
  PICKUP_CODE_TTL_MINUTES,
  type CounterPickupResult,
  type HoldingPickupCode,
} from "@yourtal/contracts/reward/holding-handover";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { hashCode, newCode } from "../outlets/outlet-spends";
import { loadHolding, settleHolding, type Runner } from "./handover-facts";
import { checkPickup, isOpen, isHandoverKind, useOutcome } from "./handover-rules";
import type { HandoverRefusal } from "./handover-rules";

export type PickupError =
  "holding_not_found" | HandoverRefusal | "pickup_not_found" | "pickup_expired" | "pickup_not_open";

type PickupRow = {
  id: string;
  holding_id: string;
  user_id: string;
  state: "issued" | "captured" | "expired" | "cancelled";
  expires_at: Date;
  title: string;
  kind: string;
  quantity: string;
  holding_state: string;
  holding_expires_at: Date | null;
  avatar_name: string | null;
};

const PICKUP_COLUMNS = sql`p.id, p.holding_id, p.user_id, p.state, p.expires_at, h.title, h.kind,
  h.quantity::text AS quantity,
  h.state AS holding_state, h.expires_at AS holding_expires_at, (SELECT a.name FROM identity.avatar a WHERE a.user_id = p.user_id) AS avatar_name`;

/**
 * WP3-T4: a member's one-time code for using a freebie, gift or prize at the business's counter.
 * Mirrors `OutletSpends`: only the code's hash is stored, the code is shown once, and the paired
 * device of the holding's own business looks it up and captures it. A plain class, so the wallet
 * (campaign pool) and the counter (devices pool) share one implementation without importing each
 * other's modules. The counter learns the item and the avatar's NAME, nothing else.
 */
export class HoldingPickups {
  constructor(private readonly db: AppDb) {}

  /** Makes a code for the member's own holding; an earlier open code is cancelled first. */
  async issue(
    userId: string,
    holdingId: string,
    now: Date = new Date(),
  ): Promise<HoldingPickupCode | PickupError> {
    return this.db.transaction(async (tx) => {
      const holding = await loadHolding(tx, { id: holdingId, userId }, true);
      if (holding === null) return "holding_not_found";
      const refused = checkPickup(holding, holding.claim, now);
      if (refused !== null) return refused;
      await tx.execute(sql`
        UPDATE reward.holding_pickup SET state = 'cancelled'
         WHERE holding_id = ${holding.id} AND state = 'issued'`);
      const code = newCode();
      const expiresAt = new Date(now.getTime() + PICKUP_CODE_TTL_MINUTES * 60_000);
      await tx.execute(sql`
        INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
        VALUES (${holding.id}, ${userId}, ${holding.region}, ${holding.businessId}, ${hashCode(code)}, ${expiresAt})`);
      return {
        holdingId: holding.id,
        title: holding.title,
        code,
        expiresAt: expiresAt.toISOString(),
      };
    });
  }

  /** The counter's preview: nothing changes. Only the holding's own business sees its codes. */
  async lookup(
    businessId: string,
    code: string,
    now: Date = new Date(),
  ): Promise<CounterPickupResult | PickupError> {
    const row = await this.byCode(this.db, businessId, code);
    if (row === null) return "pickup_not_found";
    return viewOf(row, now);
  }

  /**
   * Captures a code once: the item is used up (a prize is received) in the same transaction that
   * marks the code captured. A replay of a captured code answers the same result.
   */
  async capture(
    businessId: string,
    deviceId: string,
    code: string,
    now: Date = new Date(),
  ): Promise<CounterPickupResult | PickupError> {
    const found = await this.byCode(this.db, businessId, code);
    if (found === null) return "pickup_not_found";
    return this.db.transaction(async (tx) => {
      // Same order as `issue`: the holding first, then its code.
      const holding = await loadHolding(tx, { id: found.holding_id }, true);
      if (holding === null || holding.businessId !== businessId) return "pickup_not_found";
      const locked = await this.byCode(tx, businessId, code, true);
      if (locked === null) return "pickup_not_found";
      if (locked.state === "captured") return viewOf(locked, now);
      if (locked.state === "cancelled") return "pickup_not_open";
      if (locked.state === "expired" || new Date(locked.expires_at).getTime() <= now.getTime()) {
        await tx.execute(
          sql`UPDATE reward.holding_pickup SET state = 'expired' WHERE id = ${locked.id} AND state = 'issued'`,
        );
        return "pickup_expired";
      }
      if (!isOpen(holding, now) || !isHandoverKind(holding.kind)) return "pickup_not_open";
      await settleHolding(tx, holding, useOutcome(holding.kind, holding.id));
      await tx.execute(sql`
        UPDATE reward.holding_pickup SET state = 'captured', captured_at = ${now}, device_id = ${deviceId}
         WHERE id = ${locked.id}`);
      return viewOf({ ...locked, state: "captured" }, now);
    });
  }

  private async byCode(
    db: Runner,
    businessId: string,
    code: string,
    lock = false,
  ): Promise<PickupRow | null> {
    const rows = await db.execute<PickupRow>(sql`
      SELECT ${PICKUP_COLUMNS} FROM reward.holding_pickup p JOIN reward.holding h ON h.id = p.holding_id
       WHERE p.code_hash = ${hashCode(code)} AND h.business_id = ${businessId}
       ${lock ? sql`FOR UPDATE OF p` : sql``}`);
    return rows.rows[0] ?? null;
  }
}

function viewOf(row: PickupRow, now: Date): CounterPickupResult | PickupError {
  const lapsed = row.state === "issued" && new Date(row.expires_at).getTime() <= now.getTime();
  if (lapsed || row.state === "expired") return "pickup_expired";
  if (row.state === "cancelled") return "pickup_not_open";
  if (!isHandoverKind(row.kind) || row.avatar_name === null) return "pickup_not_found";
  // A code whose item was used or lapsed some other way is shown as closed, not as takeable.
  const itemOpen =
    row.holding_state === "ready" &&
    (row.holding_expires_at === null || new Date(row.holding_expires_at).getTime() > now.getTime());
  if (row.state === "issued" && !itemOpen) return "pickup_not_open";
  return {
    pickupId: row.id,
    itemTitle: row.title,
    itemKind: row.kind,
    quantity: Number(row.quantity),
    avatarName: row.avatar_name,
    state: row.state,
  };
}
