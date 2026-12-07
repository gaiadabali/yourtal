import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  NotFoundException,
} from "@nestjs/common";
import type {
  MemberReachOverview,
  MemberSenders,
  StaffSenderBlocks,
  VoteResult,
} from "@yourtal/contracts/spambank/reach";
import type { SpambankConfig } from "../../../config/spambank-config";
import { MAILBOX_COLUMNS } from "../ingest/db";
import type { MailboxRow } from "../ingest/db";
import { SpambankDb } from "../spambank-db";
import { SPAMBANK_CONFIG } from "../spambank.tokens";
import { castVote, decideBlock, memberSenders, staffBlocks, withdrawVote } from "./blocks.store";
import type { VoteOutcome } from "./blocks.store";
import {
  listMemberInvoices,
  loadRule,
  memberEarnings,
  memberPrice,
  setMemberPrice,
} from "./invoices.store";
import { checkPrice } from "./rules";

/** Registrable-domain shape (the opt-out link's rule): lower case, at least one dot. */
const DOMAIN =
  /^(?=.{3,253}$)[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$/;

export function canonicalSenderDomain(raw: string): string {
  const domain = raw.trim().toLowerCase();
  if (!DOMAIN.test(domain)) {
    throw new BadRequestException({ code: "invalid_domain", message: "Not a sender domain." });
  }
  return domain;
}

/**
 * The member's and staff's side of pay-to-reach and group blocking, over the raw Spambank pool. The
 * member is always the signed-in person, reached through their own active mailbox (one per avatar).
 */
@Injectable()
export class SpambankReachService {
  constructor(
    @Inject(SpambankDb) private readonly db: SpambankDb,
    @Inject(SPAMBANK_CONFIG) private readonly config: SpambankConfig,
  ) {}

  get enabled(): boolean {
    return this.config.enabled && this.config.payToReach === "simulated";
  }

  private async mailboxOf(userId: string): Promise<MailboxRow> {
    const { rows } = await this.db.pool.query<MailboxRow>(
      `SELECT ${MAILBOX_COLUMNS} FROM spambank.mailbox WHERE user_id = $1 AND status = 'active'`,
      [userId],
    );
    const mailbox = rows[0];
    if (mailbox === undefined) {
      throw new ConflictException({ code: "not_enabled", message: "Switch SpamBank on first." });
    }
    return mailbox;
  }

  private requireEnabled(): void {
    if (!this.enabled) {
      throw new NotFoundException({ code: "not_found", message: "Pay-to-reach is switched off." });
    }
  }

  async overview(userId: string): Promise<MemberReachOverview> {
    const mailbox = await this.mailboxOf(userId);
    const rule = await loadRule(this.db.pool, mailbox.region);
    const [price, earnings, invoices] = await Promise.all([
      memberPrice(this.db.pool, mailbox.id, rule),
      memberEarnings(this.db.pool, mailbox.id),
      listMemberInvoices(this.db.pool, mailbox.id),
    ]);
    return {
      enabled: this.enabled,
      simulated: true,
      rule: {
        currency: rule.currency,
        defaultMinor: rule.defaultMinor,
        minMinor: rule.minMinor,
        maxMinor: rule.maxMinor,
        invoiceTtlHours: rule.invoiceTtlHours,
        blockThreshold: rule.blockThreshold,
        privacyFloor: rule.privacyFloor,
      },
      priceMinor: price.amountMinor,
      priceIsDefault: price.isDefault,
      earnings: { currency: rule.currency, ...earnings },
      invoices,
    };
  }

  async setPrice(userId: string, amountMinor: number): Promise<MemberReachOverview> {
    this.requireEnabled();
    const mailbox = await this.mailboxOf(userId);
    const rule = await loadRule(this.db.pool, mailbox.region);
    const checked = checkPrice(rule, amountMinor);
    if (!checked.ok) {
      throw new BadRequestException({
        code: checked.code,
        message: `The price must be between ${String(rule.minMinor)} and ${String(rule.maxMinor)} (${rule.currency}, minor units).`,
      });
    }
    await setMemberPrice(this.db.pool, mailbox, rule, checked.amountMinor, new Date());
    return this.overview(userId);
  }

  async senders(userId: string): Promise<MemberSenders> {
    const mailbox = await this.mailboxOf(userId);
    return memberSenders(this.db.pool, mailbox);
  }

  async vote(userId: string, rawDomain: string, on: boolean): Promise<VoteResult> {
    this.requireEnabled();
    const domain = canonicalSenderDomain(rawDomain);
    const mailbox = await this.mailboxOf(userId);
    const outcome: VoteOutcome = on
      ? await castVote(this.db.pool, mailbox, domain, new Date())
      : await withdrawVote(this.db.pool, mailbox, domain);
    if (!outcome.ok) {
      const status =
        outcome.refusal === "daily_vote_limit" ? HttpStatus.TOO_MANY_REQUESTS : HttpStatus.CONFLICT;
      throw new HttpException(
        { code: outcome.refusal, message: refusalMessage(outcome.refusal) },
        status,
      );
    }
    return {
      senderDomain: domain,
      myVote: outcome.myVote,
      status: outcome.status,
      votes: outcome.votes,
    };
  }

  async staffList(region: "AU" | "ID"): Promise<StaffSenderBlocks> {
    return { items: await staffBlocks(this.db.pool, region) };
  }

  async staffDecide(
    region: "AU" | "ID",
    rawDomain: string,
    staffId: string,
    outcome: "lift" | "uphold",
    reason: string,
  ): Promise<void> {
    const domain = canonicalSenderDomain(rawDomain);
    const result = await decideBlock(this.db.pool, {
      region,
      orgDomain: domain,
      outcome,
      staffId,
      reason,
      now: new Date(),
    });
    if (result === "not_found") {
      throw new NotFoundException({
        code: "not_found",
        message: "No block on that sender in your region.",
      });
    }
  }
}

function refusalMessage(refusal: string): string {
  switch (refusal) {
    case "not_a_sender_of_yours":
      return "You can only vote on senders that have emailed you.";
    case "daily_vote_limit":
      return "You have used today's votes. Try again tomorrow.";
    case "already_blocked":
      return "Members have already shut this sender out.";
    default:
      return "Not possible right now.";
  }
}
