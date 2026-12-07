import { randomInt } from "node:crypto";
import {
  TENDER_MAX_BIDS_PER_BUSINESS_PER_DAY,
  TENDER_MAX_OPEN_PER_MEMBER,
  TENDER_MAX_POSTS_PER_DAY,
  type MemberTender,
  type OpenTender,
  type PlaceTenderBid,
  type PostTender,
  type TenderAward,
  type TenderCategory,
  type TenderErrorCode,
} from "@yourtal/contracts/tender/tender";
import { notifyMember, teamOf } from "../member-notice";
import type { AwardRow, BidRow, TenderRow, TenderStore } from "./tender.store";

export class TenderError extends Error {
  constructor(readonly code: TenderErrorCode) {
    super(code);
  }
}

export interface TenderMember {
  readonly userId: string;
  readonly region: "AU" | "ID";
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** How long the simulated voucher from an accepted offer stays usable. */
const AWARD_VALID_DAYS = 30;
const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

const currencyOf = (region: "AU" | "ID"): "AUD" | "IDR" => (region === "AU" ? "AUD" : "IDR");

/** Two blocks of four from an alphabet without 0/O or 1/I, read at a counter. */
export function awardCode(random: (max: number) => number = randomInt): string {
  const block = () =>
    Array.from({ length: 4 }, () => CODE_ALPHABET[random(CODE_ALPHABET.length)]).join("");
  return `${block()}-${block()}`;
}

/** docs/16 AA: the tender, from a member's post to the simulated voucher of the accepted offer. */
export class TenderService {
  private readonly now: () => Date;

  constructor(
    private readonly store: TenderStore,
    now?: () => Date,
  ) {
    this.now = now ?? (() => new Date());
  }

  // --- members -------------------------------------------------------------------------------

  async post(member: TenderMember, input: PostTender): Promise<MemberTender> {
    const now = this.now();
    const row = await this.store.transaction(async (tx) => {
      // Serialise one member's posts so the limits cannot be raced.
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tender:${member.userId}`]);
      const counts = await this.store.memberCounts(
        tx,
        member.userId,
        new Date(now.getTime() - DAY_MS),
      );
      if (counts.open >= TENDER_MAX_OPEN_PER_MEMBER || counts.recent >= TENDER_MAX_POSTS_PER_DAY) {
        throw new TenderError("tender_limit_reached");
      }
      const created = await this.store.insertTender(tx, {
        region: member.region,
        userId: member.userId,
        title: input.title,
        category: input.category,
        currency: currencyOf(member.region),
        budgetMinMinor: input.budgetMinMinor,
        budgetMaxMinor: input.budgetMaxMinor,
        district: input.district ?? null,
        closesAt: new Date(now.getTime() + input.closesInDays * DAY_MS),
        createdAt: now,
      });
      await this.store.audit(tx, {
        tenderId: created.id,
        region: created.region,
        action: "posted",
        actorKind: "member",
        actorRef: created.id,
        detail: { closesInDays: input.closesInDays },
      });
      return created;
    });
    return this.toMember(row, [], null);
  }

  async listForMember(member: TenderMember): Promise<MemberTender[]> {
    const rows = (await this.store.tendersOfMember(member.userId)).filter(
      (t) => t.region === member.region,
    );
    const ids = rows.map((t) => t.id);
    const [bids, awards] = await Promise.all([
      this.store.bidsOn(this.store.pool, ids),
      this.store.awardsOf(member.userId, ids),
    ]);
    return rows.map((t) =>
      this.toMember(
        t,
        bids.filter((b) => b.tenderId === t.id),
        awards.find((a) => a.tenderId === t.id) ?? null,
      ),
    );
  }

  async viewForMember(member: TenderMember, tenderId: string): Promise<MemberTender> {
    const row = await this.store.findTender(this.store.pool, tenderId);
    if (row === null || row.userId !== member.userId) throw new TenderError("tender_not_found");
    const [bids, awards] = await Promise.all([
      this.store.bidsOn(this.store.pool, [row.id]),
      this.store.awardsOf(member.userId, [row.id]),
    ]);
    return this.toMember(row, bids, awards[0] ?? null);
  }

  async awards(member: TenderMember): Promise<TenderAward[]> {
    return (await this.store.awardsOf(member.userId)).map(toAward);
  }

  /** The member picks one offer; it becomes a simulated voucher, the others are told. */
  async accept(member: TenderMember, tenderId: string, bidId: string): Promise<MemberTender> {
    const now = this.now();
    const outcome = await this.store.transaction(async (tx) => {
      const tender = await this.store.findTender(tx, tenderId, true);
      if (tender === null || tender.userId !== member.userId)
        throw new TenderError("tender_not_found");
      if (tender.state !== "open" || tender.closesAt <= now) throw new TenderError("tender_closed");
      const bid = await this.store.findBid(tx, bidId);
      if (bid === null || bid.tenderId !== tender.id || bid.state !== "active") {
        throw new TenderError("tender_bid_not_found");
      }
      if (bid.validUntil <= now) throw new TenderError("tender_bid_expired");
      const others = (await this.store.bidsOn(tx, [tender.id])).filter(
        (b) => b.id !== bid.id && b.state === "active",
      );
      await this.store.accept(tx, tender.id, bid.id);
      const awardId = await this.store.insertAward(tx, {
        tenderId: tender.id,
        bidId: bid.id,
        region: tender.region,
        userId: member.userId,
        businessId: bid.businessId,
        title: tender.title,
        currency: tender.currency,
        faceValueMinor: bid.priceMinor,
        commissionMinor: bid.commissionMinor,
        code: awardCode(),
        expiresAt: new Date(now.getTime() + AWARD_VALID_DAYS * DAY_MS),
      });
      const base = { tenderId: tender.id, region: tender.region };
      await this.store.audit(tx, {
        ...base,
        action: "accepted",
        actorKind: "member",
        actorRef: tender.id,
        detail: { bidId: bid.id },
      });
      await this.store.audit(tx, {
        ...base,
        action: "awarded",
        actorKind: "system",
        actorRef: "tender-accept",
        detail: {
          awardId,
          faceValueMinor: bid.priceMinor,
          commissionMinor: bid.commissionMinor,
          simulated: true,
        },
      });
      for (const lost of others) {
        await this.store.audit(tx, {
          ...base,
          action: "bid_lost",
          actorKind: "system",
          actorRef: "tender-accept",
          detail: { bidId: lost.id },
        });
      }
      return { tender, bid, others };
    });
    await this.announceAcceptance(outcome.tender, outcome.bid, outcome.others);
    return this.viewForMember(member, tenderId);
  }

  private async announceAcceptance(
    tender: TenderRow,
    won: BidRow,
    lost: readonly BidRow[],
  ): Promise<void> {
    const pool = this.store.pool;
    await notifyMember(pool, {
      userId: tender.userId,
      category: "tender_awarded",
      dedupeKey: `tender:${tender.id}`,
      args: { title: tender.title, business: won.businessName },
      metadata: { tenderId: tender.id },
    });
    for (const person of await teamOf(pool, won.businessId)) {
      await notifyMember(pool, {
        userId: person,
        category: "tender_offer_won",
        dedupeKey: `bid:${won.id}`,
        args: { title: tender.title },
        metadata: { tenderId: tender.id, bidId: won.id },
      });
    }
    for (const bid of lost) {
      for (const person of await teamOf(pool, bid.businessId)) {
        await notifyMember(pool, {
          userId: person,
          category: "tender_offer_lost",
          dedupeKey: `bid:${bid.id}`,
          args: { title: tender.title },
          metadata: { tenderId: tender.id, bidId: bid.id },
        });
      }
    }
  }

  private toMember(row: TenderRow, bids: readonly BidRow[], award: AwardRow | null): MemberTender {
    return {
      tenderId: row.id,
      region: row.region,
      title: row.title,
      category: row.category,
      currency: row.currency,
      budgetMinMinor: row.budgetMinMinor as MemberTender["budgetMinMinor"],
      budgetMaxMinor: row.budgetMaxMinor as MemberTender["budgetMaxMinor"],
      district: row.district,
      closesAt: row.closesAt.toISOString(),
      state: row.state,
      createdAt: row.createdAt.toISOString(),
      offers: bids
        .filter((b) => b.state !== "withdrawn")
        .map((b) => ({
          bidId: b.id,
          businessName: b.businessName,
          priceMinor: b.priceMinor as MemberTender["budgetMinMinor"],
          note: b.note,
          validUntil: b.validUntil.toISOString(),
          state: b.state,
        })),
      award: award === null ? null : toAward(award),
    };
  }

  // --- businesses ----------------------------------------------------------------------------

  private async counterBusiness(businessId: string) {
    const business = await this.store.businessOf(this.store.pool, businessId);
    if (business === null || !business.counter || business.suspended) {
      throw new TenderError("tender_not_a_counter_business");
    }
    return business;
  }

  async openForBusiness(businessId: string, category?: TenderCategory): Promise<OpenTender[]> {
    const business = await this.counterBusiness(businessId);
    const now = this.now();
    const rows = await this.store.tendersForBusiness(businessId, business.region, now, category);
    const bids = await this.store.bidsOn(
      this.store.pool,
      rows.map((t) => t.id),
    );
    return rows.map((t) => {
      const onThis = bids.filter((b) => b.tenderId === t.id && b.state !== "withdrawn");
      const mine = onThis.find((b) => b.businessId === businessId) ?? null;
      return {
        tenderId: t.id,
        title: t.title,
        category: t.category,
        currency: t.currency,
        budgetMinMinor: t.budgetMinMinor as OpenTender["budgetMinMinor"],
        budgetMaxMinor: t.budgetMaxMinor as OpenTender["budgetMaxMinor"],
        district: t.district,
        closesAt: t.closesAt.toISOString(),
        offerCount: onThis.length,
        myBid:
          mine === null
            ? null
            : {
                bidId: mine.id,
                priceMinor: mine.priceMinor as OpenTender["budgetMinMinor"],
                note: mine.note,
                validUntil: mine.validUntil.toISOString(),
                state: mine.state,
                commissionMinor: mine.commissionMinor as OpenTender["budgetMinMinor"],
              },
        open: t.state === "open" && t.closesAt > now,
      };
    });
  }

  async bid(
    businessId: string,
    actorId: string,
    tenderId: string,
    input: PlaceTenderBid,
  ): Promise<OpenTender> {
    const business = await this.counterBusiness(businessId);
    const now = this.now();
    const tender = await this.store.transaction(async (tx) => {
      await tx.query(`SELECT pg_advisory_xact_lock(hashtext($1))`, [`tender-bids:${businessId}`]);
      const row = await this.store.findTender(tx, tenderId, true);
      if (row === null || row.region !== business.region) throw new TenderError("tender_not_found");
      if (row.state !== "open" || row.closesAt <= now) throw new TenderError("tender_closed");
      const recent = await this.store.businessBidsSince(
        tx,
        businessId,
        new Date(now.getTime() - DAY_MS),
      );
      if (recent >= TENDER_MAX_BIDS_PER_BUSINESS_PER_DAY)
        throw new TenderError("tender_limit_reached");
      const bidId = await this.store.insertBid(tx, {
        tenderId: row.id,
        region: row.region,
        businessId,
        currency: row.currency,
        priceMinor: input.priceMinor,
        note: input.note,
        validUntil: new Date(now.getTime() + input.validDays * DAY_MS),
        placedBy: actorId,
        createdAt: now,
      });
      if (bidId === null) throw new TenderError("tender_bid_exists");
      await this.store.audit(tx, {
        tenderId: row.id,
        region: row.region,
        action: "bid",
        actorKind: "business_user",
        actorRef: actorId,
        detail: { bidId, businessId, priceMinor: input.priceMinor, commissionMinor: 0 },
      });
      return row;
    });
    await notifyMember(this.store.pool, {
      userId: tender.userId,
      category: "tender_offer_received",
      dedupeKey: `offer:${tender.id}:${businessId}`,
      args: { title: tender.title, business: business.displayName },
      metadata: { tenderId: tender.id },
    });
    const view = (await this.openForBusiness(businessId)).find((t) => t.tenderId === tenderId);
    if (view === undefined) throw new TenderError("tender_not_found");
    return view;
  }

  // --- the expiry job ------------------------------------------------------------------------

  async sweep(): Promise<number> {
    const expired = await this.store.expire(this.now());
    for (const t of expired) {
      await notifyMember(this.store.pool, {
        userId: t.userId,
        category: "tender_expired",
        dedupeKey: `tender-expired:${t.id}`,
        args: { title: t.title },
        metadata: { tenderId: t.id },
      });
    }
    return expired.length;
  }
}

export function toAward(a: AwardRow): TenderAward {
  return {
    awardId: a.id,
    title: a.title,
    businessName: a.businessName,
    currency: a.currency,
    faceValueMinor: a.faceValueMinor as TenderAward["faceValueMinor"],
    code: a.code,
    state: a.state,
    simulated: true,
    expiresAt: a.expiresAt.toISOString(),
  };
}
