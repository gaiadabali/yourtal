import { Inject, Injectable, Logger } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { basketCurrencyFor } from "@yourtal/contracts/reward/reward-basket";
import {
  TRADE_OFFER_DAYS,
  type CreateTradeOffer,
  type TradeAuditEvent,
  type TradeItemKind,
  type TradeOfferList,
  type TradeOfferView,
  type TradeRefusal,
} from "@yourtal/contracts/reward/trade";
import type { Region } from "@yourtal/contracts/region";
import { ageYearsFrom, isAdultAge } from "@yourtal/jurisdiction/age";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import {
  VOUCHER_INTERNAL_CLIENT,
  type VoucherInternalClient,
} from "../../../shared/voucher-client/voucher-internal-client";
import { avatarNameKey } from "../../avatar/naming/avatar-name";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { REWARD_CASH_SIM_ENABLED, TRADE_SWAP } from "../reward.tokens";
import { cashBalance, lockMemberCash, writeCashEntry } from "../cash/cash-book";
import { WalletTermsService } from "../terms/wallet-terms.service";
import { OPEN_STATES, type CounterRow, type OfferRow } from "./trade-offer-row";
import {
  SwapGone,
  closeCounter,
  counterCandidate,
  holdingBusy,
  swapHoldings,
  writeSwapEvents,
} from "./trade-swap";

interface Party {
  readonly userId: string;
  readonly region: Region;
  readonly avatar: string;
}

/** Shown when a member has no avatar row yet; never their real name. */
const NO_AVATAR = "A YourTal member";
const SYSTEM_ACTOR = "YourTal";

/**
 * Trades between members (docs/16 AA5): an item offered to one avatar, as a
 * transfer or for a cash price, accepted or declined by them. Only avatar
 * names cross between the two; contacts never do. Every step is one
 * `reward.trade_audit` row, and the item moves exactly once, on accept.
 *
 * A swap (WP2-T6, behind TRADE_SWAP) is a prize, instant gift or freebie for one of the recipient's:
 * offered -> countered (the recipient names their holding) -> accepted by the SENDER, when both
 * items move in one transaction. For a countered swap the roles flip: the sender accepts or declines.
 */
@Injectable()
export class TradeService {
  private readonly logger = new Logger(TradeService.name);

  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(VOUCHER_INTERNAL_CLIENT) private readonly vouchers: VoucherInternalClient,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    private readonly terms: WalletTermsService,
    @Inject(TRADE_SWAP) private readonly swapEnabled: boolean,
  ) {}

  async list(userId: string, now: Date = new Date()): Promise<TradeOfferList> {
    await this.expireDue(now);
    const offers = await this.db.execute<OfferRow>(sql`
      SELECT * FROM reward.trade_offer WHERE from_user = ${userId} OR to_user = ${userId}
       ORDER BY created_at DESC LIMIT 100`);
    const result = [];
    for (const offer of offers.rows) {
      const audit = await this.db.execute<{
        event: TradeAuditEvent["event"];
        actor: string;
        created_at: Date;
      }>(
        sql`SELECT event, actor, created_at FROM reward.trade_audit WHERE offer_id = ${offer.id} ORDER BY created_at, id`,
      );
      result.push({
        ...(await this.view(offer, userId)),
        audit: audit.rows.map((row) => ({
          event: row.event,
          actor: row.actor,
          at: new Date(row.created_at).toISOString(),
        })),
      });
    }
    return { swapEnabled: this.swapEnabled, offers: result };
  }

  async offer(
    userId: string,
    body: CreateTradeOffer,
    now: Date = new Date(),
  ): Promise<TradeOfferView | TradeRefusal> {
    const sender = await this.party(userId);
    if (sender === null) return "item_not_tradeable";
    const recipient = await this.partyByAvatar(body.recipientAvatarName);
    if (recipient?.userId === userId) return "trade_to_self";
    if (recipient === null || recipient.region !== sender.region) return "recipient_not_found";
    if (body.swap) {
      if (!this.swapEnabled) return "swap_off";
      if (body.itemKind === "voucher" || body.priceMinor !== null) return "swap_not_possible";
      // A swap moves no money but is a trade all the same: the trading terms gate it.
      const blocked = await this.terms.gate(userId, "trading");
      if (blocked !== null) return blocked;
    }
    if (body.priceMinor !== null && !this.cashSimEnabled) return "price_needs_cash";
    // WP1-T9: selling for a price needs the trading terms; giving an item away never does.
    if (body.priceMinor !== null) {
      const blocked = await this.terms.gate(userId, "trading");
      if (blocked !== null) return blocked;
    }

    const item = await this.ownedItem(userId, body.itemKind, body.itemId, body.swap ? now : null);
    if (item === null) return "item_not_tradeable";
    if (body.itemKind !== "voucher") {
      const busy = await holdingBusy(this.db, body.itemId, body.swap);
      if (busy !== null) return busy;
    }
    const currency = body.priceMinor === null ? null : basketCurrencyFor(sender.region);
    const expiresAt = new Date(now.getTime() + TRADE_OFFER_DAYS * 86_400_000);
    try {
      const offer = await this.db.transaction(async (tx) => {
        const inserted = await tx.execute<OfferRow>(sql`
          INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, holding_id, voucher_id, item_title,
                                          currency, price_minor, expires_at, swap)
          VALUES (${sender.region}, ${userId}, ${recipient.userId}, ${body.itemKind},
                  ${body.itemKind === "voucher" ? null : body.itemId}, ${body.itemKind === "voucher" ? body.itemId : null},
                  ${item.title.slice(0, 80)}, ${currency}, ${body.priceMinor}, ${expiresAt}, ${body.swap})
          RETURNING *`);
        const row = inserted.rows[0];
        if (row === undefined) throw new Error("reward.trade_offer insert returned nothing");
        await this.audit(tx, row, "offered", sender.avatar);
        return row;
      });
      return await this.view(offer, userId);
    } catch (error) {
      if (isUniqueViolation(error)) return "item_already_offered";
      throw error;
    }
  }

  /**
   * The one authorisation rule: cancel is the sender's; accept and decline are the recipient's,
   * except on a countered swap, where the sender decides on what the recipient put up.
   */
  private static actorOf(offer: OfferRow, action: "accept" | "decline" | "cancel"): string {
    if (action === "cancel") return offer.from_user;
    return offer.swap && offer.state === "countered" ? offer.from_user : offer.to_user;
  }

  async resolve(
    userId: string,
    offerId: string,
    action: "accept" | "decline" | "cancel",
    now: Date = new Date(),
  ): Promise<TradeOfferView | TradeRefusal | "offer_not_found"> {
    await this.expireDue(now);
    const found = await this.db.execute<OfferRow>(
      sql`SELECT * FROM reward.trade_offer WHERE id = ${offerId}`,
    );
    const offer = found.rows[0];
    if (offer === undefined || TradeService.actorOf(offer, action) !== userId) {
      return "offer_not_found";
    }
    if (!OPEN_STATES.includes(offer.state as (typeof OPEN_STATES)[number])) return "not_open";
    // A swap is accepted only once the recipient has named their holding.
    if (action === "accept" && offer.swap && offer.state !== "countered") return "not_open";
    const actor = (await this.party(userId))?.avatar ?? NO_AVATAR;

    if (action !== "accept") {
      const state = action === "decline" ? "declined" : "cancelled";
      const moved = await this.db.transaction(async (tx) => {
        const updated =
          await tx.execute(sql`UPDATE reward.trade_offer SET state = ${state}, resolved_at = ${now}
                                WHERE id = ${offerId} AND state IN ('offered', 'countered')`);
        if ((updated.rowCount ?? 0) === 0) return false;
        await closeCounter(tx, offerId);
        await this.audit(tx, offer, state, actor);
        return true;
      });
      if (!moved) return "not_open";
      return this.view({ ...offer, state, resolved_at: now }, userId);
    }
    if (offer.swap) return this.acceptSwap(offer, userId, actor, now);
    return this.accept(offer, userId, actor, now);
  }

  /** The recipient answers an offered swap with one of their own holdings. */
  async counter(
    userId: string,
    offerId: string,
    holdingId: string,
    now: Date = new Date(),
  ): Promise<TradeOfferView | TradeRefusal | "offer_not_found"> {
    await this.expireDue(now);
    const found = await this.db.execute<OfferRow>(
      sql`SELECT * FROM reward.trade_offer WHERE id = ${offerId}`,
    );
    const offer = found.rows[0];
    if (offer === undefined || offer.to_user !== userId || !offer.swap) return "offer_not_found";
    if (!this.swapEnabled) return "swap_off";
    if (offer.state !== "offered") return "not_open";
    const blocked = await this.terms.gate(userId, "trading");
    if (blocked !== null) return blocked;
    const me = await this.party(userId);
    if (me === null) return "item_not_tradeable";
    try {
      const outcome = await this.db.transaction(async (tx) => {
        const candidate = await counterCandidate(tx, userId, holdingId, now);
        if (typeof candidate === "string") return candidate;
        const updated = await tx.execute(sql`UPDATE reward.trade_offer SET state = 'countered'
                                              WHERE id = ${offerId} AND state = 'offered'`);
        if ((updated.rowCount ?? 0) === 0) return "not_open" as const;
        await tx.execute(sql`INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id,
                                                               counter_title, counter_kind)
                             VALUES (${offerId}, ${offer.region}, ${holdingId}, ${candidate.title.slice(0, 80)},
                                     ${candidate.kind})`);
        await this.audit(tx, offer, "countered", me.avatar);
        return "countered" as const;
      });
      if (outcome !== "countered") return outcome;
    } catch (error) {
      if (isUniqueViolation(error)) return "item_already_offered";
      throw error;
    }
    return this.view({ ...offer, state: "countered" }, userId);
  }

  /**
   * The sender accepts what the recipient put up: both holdings move in ONE transaction. If either
   * is gone (used, expired, lapsed, moved, in a handover, or the counter row erased) nothing moves,
   * and the swap is cancelled by the system.
   */
  private async acceptSwap(
    offer: OfferRow,
    senderId: string,
    senderAvatar: string,
    now: Date,
  ): Promise<TradeOfferView | TradeRefusal> {
    const blocked = await this.terms.gate(senderId, "trading");
    if (blocked !== null) return blocked;
    const recipientAvatar = (await this.party(offer.to_user))?.avatar ?? NO_AVATAR;
    try {
      const outcome = await this.db.transaction(async (tx) => {
        const updated =
          await tx.execute(sql`UPDATE reward.trade_offer SET state = 'accepted', resolved_at = ${now}
                                WHERE id = ${offer.id} AND state = 'countered'`);
        if ((updated.rowCount ?? 0) === 0) return "not_open" as const;
        const counter = await tx.execute<CounterRow>(
          sql`SELECT * FROM reward.trade_counter WHERE offer_id = ${offer.id} AND open`,
        );
        const row = counter.rows[0];
        if (row === undefined) throw new SwapGone();
        await swapHoldings(tx, offer, row, now);
        await writeSwapEvents(tx, offer, row, senderAvatar, recipientAvatar);
        await closeCounter(tx, offer.id);
        await this.audit(tx, offer, "accepted", senderAvatar);
        await this.audit(tx, offer, "delivered", SYSTEM_ACTOR);
        return row;
      });
      if (typeof outcome === "string") return outcome;
      return await this.view({ ...offer, state: "accepted", resolved_at: now }, senderId);
    } catch (error) {
      if (!(error instanceof SwapGone)) throw error;
      // The transaction rolled back, so nothing moved: close the swap for good.
      await this.db.transaction(async (tx) => {
        await tx.execute(sql`UPDATE reward.trade_offer SET state = 'cancelled', resolved_at = ${now}
                              WHERE id = ${offer.id} AND state = 'countered'`);
        await closeCounter(tx, offer.id);
        await this.audit(tx, offer, "cancelled", SYSTEM_ACTOR);
      });
      return "item_not_tradeable";
    }
  }

  private async accept(
    offer: OfferRow,
    buyerId: string,
    buyerAvatar: string,
    now: Date,
  ): Promise<TradeOfferView | TradeRefusal> {
    const price = offer.price_minor === null ? 0 : Number(offer.price_minor);
    if (price > 0) {
      if (!this.cashSimEnabled) return "price_needs_cash";
      const balance = await cashBalance(this.db, buyerId, now.getTime());
      if (balance.availableMinor < price) return "insufficient_cash";
    }
    // A voucher moves in the voucher service first (gift, then accept on the buyer's
    // behalf); a refusal there cancels the offer and nothing else moves.
    if (offer.item_kind === "voucher" && offer.voucher_id !== null) {
      const gift = await this.vouchers.gift({
        voucherId: offer.voucher_id,
        senderId: offer.from_user,
        recipientId: buyerId,
        recipientRegion: offer.region,
      });
      const accepted = gift.isOk()
        ? await this.vouchers.acceptGift({ giftId: gift.value.giftId, recipientId: buyerId })
        : gift;
      if (accepted.isErr()) {
        this.logger.warn(`trade ${offer.id}: voucher did not move (${accepted.error.code})`);
        await this.db.transaction(async (tx) => {
          await tx.execute(sql`UPDATE reward.trade_offer SET state = 'cancelled', resolved_at = ${now}
                                WHERE id = ${offer.id} AND state = 'offered'`);
          await this.audit(tx, offer, "cancelled", SYSTEM_ACTOR);
        });
        return "item_not_tradeable";
      }
    }
    const sellerAvatar = (await this.party(offer.from_user))?.avatar ?? NO_AVATAR;
    const outcome = await this.db
      .transaction(async (tx) => {
        const updated =
          await tx.execute(sql`UPDATE reward.trade_offer SET state = 'accepted', resolved_at = ${now}
                                            WHERE id = ${offer.id} AND state = 'offered'`);
        if ((updated.rowCount ?? 0) === 0) return "not_open" as const;
        if (price > 0 && offer.currency !== null) {
          await lockMemberCash(tx, buyerId);
          const balance = await cashBalance(tx, buyerId, now.getTime());
          if (balance.availableMinor < price) throw new InsufficientCash();
          const label = offer.item_title;
          await writeCashEntry(tx, {
            userId: buyerId,
            region: offer.region,
            currency: offer.currency,
            amountMinor: -price,
            kind: "trade_out",
            externalRef: `trade-out:${offer.id}`,
            label,
          });
          await writeCashEntry(tx, {
            userId: offer.from_user,
            region: offer.region,
            currency: offer.currency,
            amountMinor: price,
            kind: "trade_in",
            externalRef: `trade-in:${offer.id}`,
            label,
          });
        }
        if (offer.holding_id !== null) {
          const moved = await tx.execute(sql`UPDATE reward.holding SET user_id = ${buyerId}
                                            WHERE id = ${offer.holding_id} AND user_id = ${offer.from_user} AND state = 'ready'`);
          if ((moved.rowCount ?? 0) === 0) throw new ItemGone();
        }
        for (const [userId, event, counterpart] of [
          [offer.from_user, "sent", buyerAvatar],
          [buyerId, "received", sellerAvatar],
        ] as const) {
          await tx.execute(sql`
          INSERT INTO reward.holding_event (user_id, region, item_kind, holding_id, title, quantity, event,
                                            counterpart_avatar, external_ref)
          VALUES (${userId}, ${offer.region}, ${offer.item_kind}, ${offer.holding_id}, ${offer.item_title}, 1,
                  ${event}, ${counterpart}, ${`trade-${event}:${offer.id}`})`);
        }
        await this.audit(tx, offer, "accepted", buyerAvatar);
        await this.audit(tx, offer, "delivered", SYSTEM_ACTOR);
        return "accepted" as const;
      })
      .catch((error: unknown) => {
        if (error instanceof InsufficientCash) return "insufficient_cash" as const;
        if (error instanceof ItemGone) return "item_not_tradeable" as const;
        throw error;
      });
    if (outcome !== "accepted") return outcome;
    return this.view({ ...offer, state: "accepted", resolved_at: now }, buyerId);
  }

  private async expireDue(now: Date): Promise<void> {
    // A countered swap lapses like an offered one, and its counter is closed with it.
    const expired = await this.db.execute<OfferRow>(sql`
      WITH expired AS (
        UPDATE reward.trade_offer SET state = 'expired', resolved_at = ${now}
         WHERE state IN ('offered', 'countered') AND expires_at <= ${now} RETURNING *),
      closed AS (
        UPDATE reward.trade_counter SET open = false
         WHERE open AND offer_id IN (SELECT id FROM expired))
      SELECT * FROM expired`);
    for (const offer of expired.rows) await this.audit(this.db, offer, "expired", SYSTEM_ACTOR);
  }

  private async audit(
    tx: Pick<AppDb, "execute">,
    offer: Pick<OfferRow, "id" | "region">,
    event: TradeAuditEvent["event"],
    actor: string,
  ): Promise<void> {
    // clock_timestamp, not now(): two steps in one transaction (accepted, delivered) keep their order.
    await tx.execute(sql`INSERT INTO reward.trade_audit (offer_id, region, event, actor, created_at)
                         VALUES (${offer.id}, ${offer.region}, ${event}, ${actor}, clock_timestamp())`);
  }

  private async view(offer: OfferRow, userId: string): Promise<TradeOfferView> {
    const sent = offer.from_user === userId;
    const counterpart = await this.party(sent ? offer.to_user : offer.from_user);
    const counter = offer.swap
      ? (
          await this.db.execute<CounterRow>(
            sql`SELECT * FROM reward.trade_counter WHERE offer_id = ${offer.id}`,
          )
        ).rows[0]
      : undefined;
    return {
      offerId: offer.id,
      direction: sent ? "sent" : "received",
      itemKind: offer.item_kind,
      itemTitle: offer.item_title,
      counterpartAvatar: counterpart?.avatar ?? NO_AVATAR,
      price:
        offer.price_minor === null || offer.currency === null
          ? null
          : {
              currency: offer.currency as "AUD" | "IDR",
              amountMinor: Number(offer.price_minor) as never,
            },
      state: offer.state,
      createdAt: new Date(offer.created_at).toISOString(),
      expiresAt: new Date(offer.expires_at).toISOString(),
      resolvedAt: offer.resolved_at === null ? null : new Date(offer.resolved_at).toISOString(),
      simulated: offer.price_minor !== null,
      swap: offer.swap,
      counter:
        counter === undefined ? null : { title: counter.counter_title, kind: counter.counter_kind },
    };
  }

  /** A verified adult in good standing, with the avatar name others see. */
  private async party(userId: string): Promise<Party | null> {
    const rows = await this.db.execute<{
      user_id: string;
      region: Region;
      date_of_birth: string;
      suspended_at: Date | null;
      name: string | null;
    }>(sql`
      SELECT p.user_id, p.region, p.date_of_birth::text AS date_of_birth, p.suspended_at, a.name
        FROM identity.user_profile p LEFT JOIN identity.avatar a ON a.user_id = p.user_id
       WHERE p.user_id = ${userId}`);
    const row = rows.rows[0];
    if (row === undefined || row.suspended_at !== null) return null;
    if (!isAdultAge(ageYearsFrom(row.date_of_birth, new Date()))) return null;
    return { userId: row.user_id, region: row.region, avatar: row.name ?? NO_AVATAR };
  }

  private async partyByAvatar(name: string): Promise<Party | null> {
    const rows = await this.db.execute<{ user_id: string }>(
      sql`SELECT user_id FROM identity.avatar WHERE name_key = ${avatarNameKey(name.trim())}`,
    );
    const userId = rows.rows[0]?.user_id;
    return userId === undefined ? null : this.party(userId);
  }

  private async ownedItem(
    userId: string,
    kind: TradeItemKind,
    itemId: string,
    /** Set for a swap: an item past its own expiry cannot be put up. */
    notExpiredAt: Date | null,
  ): Promise<{ title: string } | null> {
    if (kind === "voucher") {
      try {
        const voucher = await this.vouchers.get({ voucherId: itemId, ownerId: userId });
        return voucher.isOk() ? { title: voucher.value.title } : null;
      } catch {
        // The fake client throws for a voucher it does not know; either way it is not theirs.
        return null;
      }
    }
    const rows = await this.db.execute<{ title: string }>(sql`
      SELECT title FROM reward.holding
       WHERE id = ${itemId} AND user_id = ${userId} AND kind = ${kind} AND state = 'ready'
         AND (kind <> 'prize' OR claim_step = 'to_claim')
         AND (${notExpiredAt}::timestamptz IS NULL OR expires_at IS NULL OR expires_at > ${notExpiredAt})`);
    return rows.rows[0] ?? null;
  }
}

class InsufficientCash extends Error {}
class ItemGone extends Error {}

/** drizzle wraps the driver's error: the SQLSTATE is on `.code` or one `.cause` down. */
function isUniqueViolation(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  if ((error as { code?: unknown }).code === "23505") return true;
  const cause = (error as { cause?: unknown }).cause;
  return (
    typeof cause === "object" && cause !== null && (cause as { code?: unknown }).code === "23505"
  );
}
