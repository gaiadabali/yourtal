import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import { basketCurrencyFor } from "@yourtal/contracts/reward/reward-basket";
import {
  CASH_LIMITS,
  cashRequestRefusal,
  walletCashDetailSchema,
  type CashEntryKind,
  type CashPayoutStatus,
  type CashRequestRefusal,
  type CashRequestView,
  type CreateCashRequest,
  type WalletCashDetail,
} from "@yourtal/contracts/reward/wallet-cash";
import { ageYearsFrom, isAdultAge } from "@yourtal/jurisdiction/age";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import {
  EARNING_IDENTITY_CHECK,
  type EarningIdentityCheck,
} from "../../auth/earning-check/earning-identity-check";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import {
  USER_PROFILE_REPOSITORY,
  type UserProfileRepository,
} from "../../identity/persistence/user-profile.repository";
import {
  REWARD_CASH_SETTINGS,
  REWARD_CASH_SIM_ENABLED,
  type RewardCashSettings,
} from "../reward.tokens";
import { WalletTermsService } from "../terms/wallet-terms.service";
import { cashBalance, lockMemberCash, writeCashEntry } from "./cash-book";
import {
  MEMBER_PAYOUT_ACCOUNTS,
  type MemberPayoutAccountService,
} from "./member-payout-account.service";
import { CASH_RAIL, SIMULATED_SETTLE_SECONDS, type CashRail } from "./simulated-cash-rail";

export type WalletCashError =
  | "cash_sim_disabled"
  | "no_profile"
  | "top_up_disabled"
  | "terms_not_accepted"
  | "payout_account_needed"
  | CashRequestRefusal;

type RequestRow = {
  id: string;
  user_id: string;
  region: string;
  currency: string;
  direction: "top_up" | "cash_out";
  amount_minor: string;
  state: "pending" | "paid" | "refused";
  identity_check: "passed" | "not_needed";
  created_at: Date;
  settled_at: Date | null;
  /** WP1-T6: from the payout row and its account; null on the book rail and for a top-up. */
  payout_status: CashPayoutStatus | null;
  payout_last4: string | null;
};

/** A request with its payout (if any) and the account it goes to. */
const REQUEST_SELECT = sql`
  SELECT r.*, p.status AS payout_status, a.bank_last4 AS payout_last4
    FROM reward.cash_request r
    LEFT JOIN reward.cash_payout p ON p.request_id = r.id
    LEFT JOIN reward.member_payout_account a ON a.account_ref = p.account_ref`;

const HISTORY_LIMIT = 100;

/**
 * Cash top-up and cash-out (docs/16 AA3), through the simulated rail only.
 * A cash-out takes the cash off the balance at once (so it cannot be spent
 * twice) and is `pending` until the rail settles it; a top-up adds the cash
 * when it settles. Settlement runs on read, after a short simulated delay.
 */
@Injectable()
export class WalletCashService {
  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(CASH_RAIL) private readonly rail: CashRail,
    @Inject(EARNING_IDENTITY_CHECK) private readonly identity: EarningIdentityCheck,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    @Inject(REWARD_CASH_SETTINGS) private readonly settings: RewardCashSettings,
    private readonly terms: WalletTermsService,
    @Inject(MEMBER_PAYOUT_ACCOUNTS) private readonly payoutAccounts: MemberPayoutAccountService,
  ) {}

  async detail(
    userId: string,
    now: Date = new Date(),
  ): Promise<WalletCashDetail | WalletCashError> {
    if (!this.cashSimEnabled) return "cash_sim_disabled";
    const profile = await this.profiles.findByUserId(userId);
    if (profile === null) return "no_profile";
    await this.settleDue(userId, now);
    const currency = basketCurrencyFor(profile.region);
    const limits = CASH_LIMITS[currency];
    const balance = await cashBalance(this.db, userId, now.getTime());
    const requests = await this.db.execute<RequestRow>(sql`
      ${REQUEST_SELECT} WHERE r.user_id = ${userId} ORDER BY r.created_at DESC LIMIT ${HISTORY_LIMIT}`);
    const history = await this.db.execute<{
      kind: CashEntryKind;
      amount_minor: string;
      created_at: Date;
      label: string | null;
    }>(sql`SELECT kind, amount_minor, created_at, label FROM reward.cash_sim_entry
            WHERE user_id = ${userId} ORDER BY created_at DESC, id LIMIT ${HISTORY_LIMIT}`);
    return walletCashDetailSchema.parse({
      currency,
      ...balance,
      minCashOutMinor: limits.minCashOut,
      minTopUpMinor: limits.minTopUp,
      maxTopUpMinor: limits.maxTopUp,
      requests: requests.rows.map(toView),
      history: history.rows.map((row) => ({
        kind: row.kind,
        amountMinor: Number(row.amount_minor),
        createdAt: new Date(row.created_at).toISOString(),
        ...(row.label === null ? {} : { label: row.label }),
      })),
      simulated: true,
      topUpEnabled: this.settings.topUpEnabled,
    });
  }

  async request(
    userId: string,
    body: CreateCashRequest,
    now: Date = new Date(),
  ): Promise<CashRequestView | WalletCashError> {
    if (!this.cashSimEnabled) return "cash_sim_disabled";
    const profile = await this.profiles.findByUserId(userId);
    if (profile === null) return "no_profile";
    // OD-3: top-up creates demo cash out of nothing, so it is off unless switched on.
    if (body.direction === "top_up" && !this.settings.topUpEnabled) return "top_up_disabled";
    const currency = basketCurrencyFor(profile.region);
    if (body.direction === "cash_out") {
      const blocked = await this.terms.gate(userId, "cash_out"); // WP1-T9: only once published
      if (blocked !== null) return blocked;
      // The identity check before cash leaves (stub: a verified adult in good standing).
      const adult = isAdultAge(ageYearsFrom(profile.dateOfBirth, now));
      const verdict = await this.identity.verdictFor(userId, profile.region);
      if (!adult || !verdict.mayEarn || profile.suspendedAt !== null)
        return "identity_check_required";
    }
    // WP1-T6 (OD-4): on the payout rail an AU cash-out goes to the member's own ready payout
    // account. Indonesia has no payout accounts, so its cash-outs stay book entries.
    const payoutTo =
      body.direction === "cash_out" &&
      this.settings.cashOutRail === "payout" &&
      profile.region === "AU"
        ? await this.payoutAccounts.readyAccount(userId)
        : undefined;
    if (payoutTo === null) return "payout_account_needed";
    const settlesAt = new Date(now.getTime() + SIMULATED_SETTLE_SECONDS * 1000);
    return this.db.transaction(async (tx) => {
      await lockMemberCash(tx, userId);
      const balance = await cashBalance(tx, userId, now.getTime());
      const refusal = cashRequestRefusal(
        body.direction,
        currency,
        body.amountMinor,
        balance.availableMinor,
      );
      if (refusal !== null) return refusal;
      const inserted = await tx.execute<RequestRow>(sql`
        INSERT INTO reward.cash_request (user_id, region, currency, direction, amount_minor, identity_check, settles_at)
        VALUES (${userId}, ${profile.region}, ${currency}, ${body.direction}, ${body.amountMinor},
                ${body.direction === "cash_out" ? "passed" : "not_needed"}, ${settlesAt})
        RETURNING *`);
      const row = inserted.rows[0];
      if (row === undefined) throw new Error("reward.cash_request insert returned nothing");
      if (body.direction === "cash_out") {
        await writeCashEntry(tx, {
          userId,
          region: profile.region,
          currency,
          amountMinor: -Number(body.amountMinor),
          kind: "cash_out",
          externalRef: `cash-out:${row.id}`,
        });
      }
      if (payoutTo !== undefined) {
        // Same transaction as the request and its debit: the sweep (CashPayoutRunner) pays it out.
        await tx.execute(sql`
          INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref)
          VALUES (${row.id}, ${userId}, 'AU', ${payoutTo.account_ref})`);
        return toView({
          ...row,
          payout_status: "transfer_pending",
          payout_last4: payoutTo.bank_last4,
        });
      }
      return toView({ ...row, payout_status: null, payout_last4: null });
    });
  }

  /**
   * Settles the member's due requests through the book rail; a top-up's cash lands here. A
   * request with a payout row is the payout rail's (CashPayoutRunner), never settled here.
   */
  async settleDue(userId: string, now: Date = new Date()): Promise<number> {
    const due = await this.db.execute<{ id: string }>(sql`
      SELECT r.id FROM reward.cash_request r
       WHERE r.user_id = ${userId} AND r.state = 'pending' AND r.settles_at <= ${now}
         AND NOT EXISTS (SELECT 1 FROM reward.cash_payout p WHERE p.request_id = r.id)`);
    let settled = 0;
    for (const { id } of due.rows) {
      const done = await this.db.transaction(async (tx) => {
        const locked = await tx.execute<RequestRow>(sql`
          SELECT * FROM reward.cash_request r WHERE id = ${id} AND state = 'pending'
             AND NOT EXISTS (SELECT 1 FROM reward.cash_payout p WHERE p.request_id = r.id)
             FOR UPDATE SKIP LOCKED`);
        const row = locked.rows[0];
        if (row === undefined) return false;
        const amount = Number(row.amount_minor);
        const ref = await this.rail.settle(row.direction, amount, row.currency);
        await tx.execute(sql`UPDATE reward.cash_request SET state = 'paid', rail_ref = ${ref}, settled_at = ${now}
                              WHERE id = ${id}`);
        if (row.direction === "top_up") {
          await writeCashEntry(tx, {
            userId: row.user_id,
            region: row.region,
            currency: row.currency,
            amountMinor: amount,
            kind: "top_up",
            externalRef: `top-up:${row.id}`,
          });
        }
        return true;
      });
      if (done) settled += 1;
    }
    return settled;
  }
}

function toView(row: RequestRow): CashRequestView {
  return {
    requestId: row.id,
    direction: row.direction,
    currency: row.currency as CashRequestView["currency"],
    amountMinor: Number(row.amount_minor) as CashRequestView["amountMinor"],
    state: row.state,
    identityCheck: row.identity_check,
    createdAt: new Date(row.created_at).toISOString(),
    settledAt: row.settled_at === null ? null : new Date(row.settled_at).toISOString(),
    payout:
      row.payout_status === null || row.payout_status === undefined
        ? null
        : { status: row.payout_status, bankLast4: row.payout_last4 ?? null },
  };
}
