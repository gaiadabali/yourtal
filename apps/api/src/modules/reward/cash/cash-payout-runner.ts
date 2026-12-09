import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { Currency } from "@yourtal/contracts/money/currency";
import type { BoundaryFailure } from "@yourtal/drivers/fault-engine";
import type { PayoutAccountsDriver } from "@yourtal/drivers/payout-accounts";
import { PAYMENT_PROVIDERS } from "../../../shared/drivers/payment-providers.module";
import type { RegionPaymentProviders } from "../../../shared/drivers/payment-providers.module";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import {
  PAYMENT_EVENT_HANDLERS,
  type PaymentEventHandlers,
} from "../../payments/payment-event-handlers";
import {
  REWARD_CASH_SETTINGS,
  REWARD_CASH_SIM_ENABLED,
  type RewardCashSettings,
} from "../reward.tokens";
import { writeCashEntry, type SqlRunner } from "./cash-book";

const SWEEP_MS = 15_000;
/** Rows one sweep takes on; the rest wait for the next. */
const SWEEP_BATCH = 20;

type DueRow = {
  request_id: string;
  user_id: string;
  region: string;
  account_ref: string;
  attempt: number;
  amount_minor: string;
  currency: Currency;
};

type Outcome = "paid" | "failed";

/**
 * Demo cash-out on the payout rail (WP1-T6, OD-4). The request, its debit and a
 * `transfer_pending` payout row commit together (WalletCashService); this sweep then
 * moves the money through the `disbursement` payout-accounts driver: a transfer to the
 * member's account, then a payout to their (demo) bank.
 *
 * Money safety:
 * - one row at a time under `FOR UPDATE SKIP LOCKED`, held across the driver calls, so two
 *   sweeps never call the driver for the same row;
 * - the idempotency keys are fixed per request (`cash-out:<id>:transfer`,
 *   `cash-out:<id>:payout:<attempt>`), so a crash between the calls and a re-run moves the
 *   money once;
 * - `payout.paid` / `payout.failed` match by payout ref or by the `cash-out:<id>` reference,
 *   only from an open status, so a replayed or early webhook changes nothing twice;
 * - a failure returns the cash once: `cash-out-return:<id>` is a unique book reference.
 */
@Injectable()
export class CashPayoutRunner implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CashPayoutRunner.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(PAYMENT_PROVIDERS) private readonly providers: RegionPaymentProviders,
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(REWARD_CASH_SETTINGS) private readonly settings: RewardCashSettings,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    @Inject(PAYMENT_EVENT_HANDLERS) handlers: PaymentEventHandlers,
  ) {
    // Always listening: a payout made before a switch-off or a restart still settles.
    this.registerHandlers(handlers);
  }

  private driver(): PayoutAccountsDriver {
    return this.providers.AU.payoutAccounts;
  }

  onModuleInit(): void {
    // Tests drive the sweep themselves.
    if (
      !this.cashSimEnabled ||
      this.settings.cashOutRail !== "payout" ||
      process.env["VITEST"] !== undefined
    )
      return;
    this.timer = setInterval(() => void this.sweepQuietly(), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }

  /** Moves every waiting payout one step; returns how many rows it advanced. */
  async sweep(): Promise<number> {
    let advanced = 0;
    for (let i = 0; i < SWEEP_BATCH; i += 1) {
      const moved = await this.db.transaction(async (tx) => {
        const due = await tx.execute<DueRow>(sql`
          SELECT p.request_id, p.user_id, p.region, p.account_ref, p.attempt, r.amount_minor, r.currency
            FROM reward.cash_payout p JOIN reward.cash_request r ON r.id = p.request_id
           WHERE p.status = 'transfer_pending'
           ORDER BY p.created_at
           LIMIT 1
             FOR UPDATE OF p SKIP LOCKED`);
        const row = due.rows[0];
        if (row === undefined) return null;
        await this.advance(tx, row);
        return row.request_id;
      });
      if (moved === null) break;
      advanced += 1;
    }
    return advanced;
  }

  private async advance(tx: SqlRunner, row: DueRow): Promise<void> {
    const id = row.request_id;
    const money = {
      amountMinor: Number(row.amount_minor),
      currency: row.currency,
      accountRef: row.account_ref,
      reference: `cash-out:${id}`,
    };
    const transfer = await this.driver().transfer({
      ...money,
      idempotencyKey: `cash-out:${id}:transfer`,
    });
    if (transfer.isErr()) return this.onDriverFailure(tx, row, transfer.error);
    await tx.execute(sql`UPDATE reward.cash_payout SET transfer_ref = ${transfer.value.transferRef}, updated_at = now()
                          WHERE request_id = ${id}`);
    const payout = await this.driver().payout({
      ...money,
      idempotencyKey: `cash-out:${id}:payout:${String(row.attempt)}`,
    });
    if (payout.isErr()) return this.onDriverFailure(tx, row, payout.error);
    await tx.execute(sql`UPDATE reward.cash_payout SET status = 'payout_pending', payout_ref = ${payout.value.payoutRef},
                                updated_at = now()
                          WHERE request_id = ${id} AND status = 'transfer_pending'`);
    // The simulated driver pays at once; Stripe (and paysim) say so later by webhook.
    if (payout.value.status === "paid") await this.settle(tx, { requestId: id }, "paid", null);
  }

  /** A call that may have gone through stays waiting: the next sweep repeats it with the same key. */
  private async onDriverFailure(tx: SqlRunner, row: DueRow, failure: BoundaryFailure) {
    if (failure.mayHaveSucceeded || failure.kind !== "declined") {
      this.logger.warn(`cash-out ${row.request_id}: ${failure.kind}, retried next sweep`);
      return;
    }
    await this.settle(tx, { requestId: row.request_id }, "failed", "declined");
  }

  /** Webhooks: every handler ignores what is not a member cash-out and is safe to run twice. */
  private registerHandlers(handlers: PaymentEventHandlers): void {
    const on =
      (outcome: Outcome) =>
      async (event: {
        payoutRef: string;
        reference: string | null;
        failureCode: string | null;
      }) => {
        const requestId = cashOutId(event.reference);
        await this.db.transaction((tx) =>
          this.settle(
            tx,
            { payoutRef: event.payoutRef, requestId },
            outcome,
            outcome === "failed" ? (event.failureCode ?? "payout_failed") : null,
          ),
        );
      };
    handlers.on("payout.paid", on("paid"));
    handlers.on("payout.failed", on("failed"));
  }

  /**
   * Closes one payout and its request, from an open status only. A failure returns the
   * cash to the wallet once (`cash-out-return:<id>` is unique). Returns false when there
   * was nothing open to close (not ours, or already closed).
   */
  private async settle(
    tx: SqlRunner,
    match: { payoutRef?: string; requestId?: string | null },
    outcome: Outcome,
    failureCode: string | null,
  ): Promise<boolean> {
    const byRef = match.payoutRef === undefined ? sql`false` : sql`payout_ref = ${match.payoutRef}`;
    const byId =
      match.requestId === undefined || match.requestId === null
        ? sql`false`
        : sql`request_id = ${match.requestId}::uuid`;
    const closed = await tx.execute<{
      request_id: string;
      user_id: string;
      region: string;
      payout_ref: string | null;
    }>(sql`
      UPDATE reward.cash_payout
         SET status = ${outcome}, failure_code = ${failureCode}, updated_at = now()
       WHERE (${byRef} OR ${byId}) AND status IN ('transfer_pending', 'payout_pending')
      RETURNING request_id, user_id, region, payout_ref`);
    const row = closed.rows[0];
    if (row === undefined) return false;
    const requests = await tx.execute<{ amount_minor: string; currency: string }>(sql`
      UPDATE reward.cash_request
         SET state = ${outcome === "paid" ? "paid" : "refused"}, rail_ref = ${row.payout_ref}, settled_at = now()
       WHERE id = ${row.request_id} AND state = 'pending'
      RETURNING amount_minor, currency`);
    const request = requests.rows[0];
    if (outcome === "failed" && request !== undefined) {
      await writeCashEntry(tx, {
        userId: row.user_id,
        region: row.region,
        currency: request.currency,
        amountMinor: Number(request.amount_minor),
        kind: "cash_out_return",
        externalRef: `cash-out-return:${row.request_id}`,
      });
    }
    return true;
  }

  private async sweepQuietly(): Promise<void> {
    try {
      const n = await this.sweep();
      if (n > 0) this.logger.log(`advanced ${String(n)} cash-out payout(s)`);
    } catch (error) {
      this.logger.error(
        `cash-out payout sweep failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Our request id from a `cash-out:<uuid>` reference; null for anything else. */
function cashOutId(reference: string | null): string | null {
  if (reference === null || !reference.startsWith("cash-out:")) return null;
  const id = reference.slice("cash-out:".length);
  return UUID.test(id) ? id : null;
}
