import { sql } from "drizzle-orm";
import type { TradeRefusal } from "@yourtal/contracts/reward/trade";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { CounterRow, OfferRow } from "./trade-offer-row";

type Db = Pick<AppDb, "execute">;

/** Thrown inside the swap transaction so that nothing at all moves. */
export class SwapGone extends Error {}

/**
 * Still movable: a prize `to_claim`, a gift or freebie `ready`, not past its own expiry, and with
 * no pickup code or post/email claim in flight (WP3).
 */
const MOVABLE = (
  now: Date,
) => sql`h.state = 'ready' AND (h.kind <> 'prize' OR h.claim_step = 'to_claim')
  AND (h.expires_at IS NULL OR h.expires_at > ${now})
  AND NOT EXISTS (SELECT 1 FROM reward.holding_pickup p WHERE p.holding_id = h.id AND p.state = 'issued')
  AND NOT EXISTS (SELECT 1 FROM reward.holding_claim c WHERE c.holding_id = h.id AND c.state IN ('requested', 'sent'))`;

/** Why a holding cannot be put up now, or null. `handover` is only checked for swaps. */
export async function holdingBusy(
  db: Db,
  holdingId: string,
  handover: boolean,
): Promise<"item_in_handover" | "item_already_offered" | null> {
  const rows = await db.execute<{ in_handover: boolean; on_offer: boolean }>(sql`
    SELECT EXISTS (SELECT 1 FROM reward.holding_pickup WHERE holding_id = ${holdingId} AND state = 'issued')
        OR EXISTS (SELECT 1 FROM reward.holding_claim WHERE holding_id = ${holdingId} AND state IN ('requested', 'sent'))
           AS in_handover,
           EXISTS (SELECT 1 FROM reward.trade_offer WHERE holding_id = ${holdingId} AND state IN ('offered', 'countered'))
        OR EXISTS (SELECT 1 FROM reward.trade_counter WHERE counter_holding_id = ${holdingId} AND open)
           AS on_offer`);
  const row = rows.rows[0];
  if (row?.on_offer === true) return "item_already_offered";
  return handover && row?.in_handover === true ? "item_in_handover" : null;
}

/** B's own holding for a counter: locked, owned, movable, and not already on offer or in a handover. */
export async function counterCandidate(
  tx: Db,
  userId: string,
  holdingId: string,
  now: Date,
): Promise<{ title: string; kind: CounterRow["counter_kind"] } | TradeRefusal> {
  const rows = await tx.execute<{ title: string; kind: CounterRow["counter_kind"] }>(sql`
    SELECT h.title, h.kind FROM reward.holding h
     WHERE h.id = ${holdingId} AND h.user_id = ${userId} AND h.kind IN ('prize', 'instant_gift', 'freebie')
       AND h.state = 'ready' AND (h.kind <> 'prize' OR h.claim_step = 'to_claim')
       AND (h.expires_at IS NULL OR h.expires_at > ${now})
       FOR UPDATE OF h`);
  const row = rows.rows[0];
  if (row === undefined) return "item_not_tradeable";
  return (await holdingBusy(tx, holdingId, true)) ?? row;
}

/** Move one holding if it is still the owner's and movable; false when nothing moved. */
async function moveHolding(
  tx: Db,
  holdingId: string,
  from: string,
  to: string,
  now: Date,
): Promise<boolean> {
  const moved = await tx.execute(sql`UPDATE reward.holding h SET user_id = ${to}
     WHERE h.id = ${holdingId} AND h.user_id = ${from} AND ${MOVABLE(now)}`);
  return (moved.rowCount ?? 0) > 0;
}

/** Both items, or neither: the caller's transaction rolls back when this throws. */
export async function swapHoldings(
  tx: Db,
  offer: OfferRow,
  counter: CounterRow,
  now: Date,
): Promise<void> {
  if (offer.holding_id === null) throw new SwapGone();
  const first = await moveHolding(tx, offer.holding_id, offer.from_user, offer.to_user, now);
  const second = await moveHolding(
    tx,
    counter.counter_holding_id,
    offer.to_user,
    offer.from_user,
    now,
  );
  if (!first || !second) throw new SwapGone();
}

/** One sent and one received event per side, per item, with the other side's avatar. */
export async function writeSwapEvents(
  tx: Db,
  offer: OfferRow,
  counter: CounterRow,
  senderAvatar: string,
  recipientAvatar: string,
): Promise<void> {
  const event = async (
    userId: string,
    item: { kind: string; holdingId: string | null; title: string },
    name: "sent" | "received",
    avatar: string,
    ref: string,
  ) => {
    await tx.execute(sql`
      INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event,
                                        counterpart_avatar, external_ref)
      VALUES (${userId}, ${offer.region}, ${item.kind}, ${item.holdingId}, ${item.title}, 1, ${name},
              ${avatar}, ${`${ref}:${offer.id}`})`);
  };
  const given = { kind: offer.item_kind, holdingId: offer.holding_id, title: offer.item_title };
  const taken = {
    kind: counter.counter_kind,
    holdingId: counter.counter_holding_id,
    title: counter.counter_title,
  };
  await event(offer.from_user, given, "sent", recipientAvatar, "trade-sent");
  await event(offer.to_user, given, "received", senderAvatar, "trade-received");
  await event(offer.to_user, taken, "sent", senderAvatar, "trade-swap-sent");
  await event(offer.from_user, taken, "received", recipientAvatar, "trade-swap-received");
}

/** Every resolution closes the counter, so its holding can back another swap. */
export async function closeCounter(tx: Db, offerId: string): Promise<void> {
  await tx.execute(
    sql`UPDATE reward.trade_counter SET open = false WHERE offer_id = ${offerId} AND open`,
  );
}
