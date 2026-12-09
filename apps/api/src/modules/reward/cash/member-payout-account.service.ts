import { sql } from "drizzle-orm";
import type { MemberPayoutAccountView } from "@yourtal/contracts/reward/wallet-cash";
import type { PayoutAccount, PayoutAccountsDriver } from "@yourtal/drivers/payout-accounts";
import type { RegionPaymentProviders } from "../../../shared/drivers/payment-providers.module";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { PaymentEventHandlers } from "../../payments/payment-event-handlers";

export type CashOutRail = "book" | "payout";
export type PayoutAccountRefusal = "feature_off" | "not_in_region" | "provider_failed";

export type MemberPayoutAccountRow = {
  user_id: string;
  provider: string;
  account_ref: string;
  payouts_enabled: boolean;
  details_submitted: boolean;
  bank_last4: string | null;
};

export const MEMBER_PAYOUT_ACCOUNTS = Symbol("MEMBER_PAYOUT_ACCOUNTS");

/** Where the processor's page sends the member back to. */
const RETURN_PATH = "/wallet/cash";

/**
 * A member's own payout account for demo cash-out (WP1-T5, OD-4). Australia only, through the
 * `disbursement` payout-accounts driver: paysim Connect on staging, the simulated driver in
 * tests. Modelled on ConnectedAccountsService, keyed on the member so a retry or a second tab
 * gets the same account. Under `REWARD_CASH_OUT_RAIL=book` every route answers `feature_off`.
 */
export class MemberPayoutAccountService {
  constructor(
    private readonly providers: RegionPaymentProviders,
    private readonly db: AppDb,
    private readonly webOrigin: string,
    readonly rail: CashOutRail,
  ) {}

  private driver(): PayoutAccountsDriver {
    return this.providers.AU.payoutAccounts;
  }

  async view(
    userId: string,
    region: string,
  ): Promise<MemberPayoutAccountView | PayoutAccountRefusal> {
    if (this.rail !== "payout") return "feature_off";
    if (region !== "AU") return "not_in_region";
    let row = await this.find(userId);
    if (row !== null && !isReady(row)) row = (await this.refresh(row.account_ref)) ?? row;
    return toView(row);
  }

  /** The member's ready account, or null: a cash-out on the payout rail needs one. */
  async readyAccount(userId: string): Promise<MemberPayoutAccountRow | null> {
    const row = await this.find(userId);
    return row !== null && isReady(row) ? row : null;
  }

  async link(userId: string, region: string): Promise<{ url: string } | PayoutAccountRefusal> {
    if (this.rail !== "payout") return "feature_off";
    if (region !== "AU") return "not_in_region";
    const driver = this.driver();
    let row = await this.find(userId);
    if (row === null) {
      const created = await driver.createAccount({
        idempotencyKey: `member-payout-account:${userId}`,
        reference: `member:${userId}`,
        kind: "member",
        payoutSchedule: "manual",
      });
      if (created.isErr()) return "provider_failed";
      await this.db.execute(sql`
        INSERT INTO reward.member_payout_account (user_id, region, provider, account_ref)
        VALUES (${userId}, 'AU', ${driver.provider}, ${created.value.accountRef})
        ON CONFLICT (user_id) DO NOTHING`);
      row = await this.find(userId);
      if (row === null) return "provider_failed";
    }
    const link = await driver.onboardingLink({
      accountRef: row.account_ref,
      returnUrl: `${this.webOrigin}${RETURN_PATH}?payouts=returned`,
      refreshUrl: `${this.webOrigin}${RETURN_PATH}`,
      purpose: row.details_submitted ? "update" : "onboarding",
    });
    if (link.isErr()) return "provider_failed";
    // The simulated provider asks nothing, so its account is ready now.
    if (driver.provider === "simulated") await this.refresh(row.account_ref);
    return { url: link.value.url };
  }

  /** `account.updated`: ignores any account that is not a member's, and is safe to run twice. */
  registerHandlers(handlers: PaymentEventHandlers): void {
    handlers.on("account.updated", async (event) => {
      const known = await this.db.execute(
        sql`SELECT 1 FROM reward.member_payout_account WHERE account_ref = ${event.accountRef}`,
      );
      if (known.rows.length === 0) return;
      // Re-read: deliveries can arrive out of order, so the event's snapshot may be stale.
      const fetched = await this.driver().getAccount(event.accountRef);
      if (fetched.isErr()) throw new Error(`account ${event.accountRef}: ${fetched.error.detail}`);
      await this.store(fetched.value);
    });
  }

  private async find(userId: string): Promise<MemberPayoutAccountRow | null> {
    const rows = await this.db.execute<MemberPayoutAccountRow>(sql`
      SELECT user_id, provider, account_ref, payouts_enabled, details_submitted, bank_last4
        FROM reward.member_payout_account WHERE user_id = ${userId}`);
    return rows.rows[0] ?? null;
  }

  private async refresh(accountRef: string): Promise<MemberPayoutAccountRow | null> {
    const fetched = await this.driver().getAccount(accountRef);
    return fetched.isErr() ? null : this.store(fetched.value);
  }

  private async store(account: PayoutAccount): Promise<MemberPayoutAccountRow | null> {
    const last4 =
      account.bankLast4 !== null && /^\d{4}$/.test(account.bankLast4) ? account.bankLast4 : null;
    const rows = await this.db.execute<MemberPayoutAccountRow>(sql`
      UPDATE reward.member_payout_account
         SET payouts_enabled = ${account.payoutsEnabled}, details_submitted = ${account.detailsSubmitted},
             bank_last4 = ${last4}, updated_at = now()
       WHERE account_ref = ${account.accountRef}
      RETURNING user_id, provider, account_ref, payouts_enabled, details_submitted, bank_last4`);
    return rows.rows[0] ?? null;
  }
}

function isReady(row: Pick<MemberPayoutAccountRow, "payouts_enabled" | "details_submitted">) {
  return row.payouts_enabled && row.details_submitted;
}

function toView(row: MemberPayoutAccountRow | null): MemberPayoutAccountView {
  if (row === null) return { state: "none", bankLast4: null };
  return { state: isReady(row) ? "ready" : "needs_details", bankLast4: row.bank_last4 };
}
