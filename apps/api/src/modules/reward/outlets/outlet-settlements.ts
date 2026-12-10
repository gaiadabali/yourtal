import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import type { Currency } from "@yourtal/contracts/money/currency";
import {
  OUTLET_SETTLEMENT_LIMIT,
  type OutletSettlement,
  type OutletSettlementState,
  type StaffOutletSettlement,
} from "@yourtal/contracts/reward/outlet-settlement";
import type { BoundaryFailure } from "@yourtal/drivers/fault-engine";
import type { PayoutAccountsDriver } from "@yourtal/drivers/payout-accounts";
import {
  PAYMENT_PROVIDERS,
  type RegionPaymentProviders,
} from "../../../shared/drivers/payment-providers.module";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import {
  PAYMENT_EVENT_HANDLERS,
  type PaymentEventHandlers,
} from "../../payments/payment-event-handlers";
import { PARTNER_OUTLETS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";

const SWEEP_MS = 10 * 60_000;
const WEEK_MS = 7 * 86_400_000;
/** A period closes this long after it ends, so a capture in flight at the boundary has landed. */
const CLOSE_GRACE_MS = 10 * 60_000;
const SWEEP_BATCH = 20;

export type SettlementRefusal = "settlement_not_found";

type SettlementRow = {
  id: string;
  outlet_id: string;
  outlet_name: string;
  business_id: string;
  currency: Currency;
  period_start: Date;
  period_end: Date;
  spend_minor: string;
  uplift_minor: string;
  total_minor: string;
  state: OutletSettlementState;
  transfer_ref: string | null;
  approved_at: Date | null;
  paid_at: Date | null;
  failure_reason: string | null;
};

const COLUMNS = sql`s.id, s.outlet_id, o.name AS outlet_name, s.business_id::text AS business_id, s.currency,
  s.period_start, s.period_end, s.spend_minor, s.uplift_minor, s.total_minor, s.state, s.transfer_ref,
  s.approved_at, s.paid_at, s.failure_reason`;

const iso = (d: Date | null): string | null => (d === null ? null : new Date(d).toISOString());

function toView(row: SettlementRow): OutletSettlement {
  return {
    settlementId: row.id,
    outletId: row.outlet_id,
    outletName: row.outlet_name,
    currency: row.currency,
    periodStart: new Date(row.period_start).toISOString(),
    periodEnd: new Date(row.period_end).toISOString(),
    spendMinor: Number(row.spend_minor) as OutletSettlement["spendMinor"],
    upliftMinor: Number(row.uplift_minor) as OutletSettlement["upliftMinor"],
    totalMinor: Number(row.total_minor) as OutletSettlement["totalMinor"],
    state: row.state,
    transferRef: row.transfer_ref,
    approvedAt: iso(row.approved_at),
    paidAt: iso(row.paid_at),
    failureReason: row.failure_reason,
  };
}

/** Monday 00:00 UTC of the week a moment falls in. */
export function weekStartUtc(at: Date): Date {
  const day = new Date(Date.UTC(at.getUTCFullYear(), at.getUTCMonth(), at.getUTCDate()));
  const sinceMonday = (day.getUTCDay() + 6) % 7;
  return new Date(day.getTime() - sinceMonday * 86_400_000);
}

/**
 * Paying partner outlets what members spent (WP2-T5, AA4). Demo money on paysim:
 * - `closeDue` (weekly sweep) folds each outlet's captured spends of a finished week into one
 *   `reward.outlet_settlement`: member cash plus uplift. A spend sits in exactly one settlement
 *   (`settlement_id`), and the unique (outlet, period) row makes a re-run add nothing.
 * - Finance approves in Staff; the transfer then goes through the payout-accounts driver to the
 *   business's connected account with key `outlet-settlement:<id>`, so a crash and a re-run
 *   move the money once. No account: `account_needed` (Studio says "Add payout details").
 *   A declined transfer: `failed`. A lost answer stays `approved` and the sweep repeats it.
 * - `account.updated` retries that business's `account_needed` and `failed` settlements.
 * Nothing here writes `ledger.statement`.
 */
@Injectable()
export class OutletSettlementService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(OutletSettlementService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(PAYMENT_PROVIDERS) private readonly providers: RegionPaymentProviders,
    @Inject(PARTNER_OUTLETS) private readonly enabled: boolean,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
    @Inject(PAYMENT_EVENT_HANDLERS) handlers: PaymentEventHandlers,
  ) {
    // Always listening: a settlement waiting for details moves on whenever the account is ready.
    handlers.on("account.updated", async (event) => {
      await this.retryForAccount(event.accountRef);
    });
  }

  private driver(): PayoutAccountsDriver {
    return this.providers.AU.payoutAccounts;
  }

  get active(): boolean {
    return this.enabled && this.cashSimEnabled;
  }

  onModuleInit(): void {
    // Tests drive the sweep themselves.
    if (!this.active || process.env["VITEST"] !== undefined) return;
    this.timer = setInterval(() => void this.sweepQuietly(), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }

  // --- reads ----------------------------------------------------------------

  async listForBusiness(businessId: string): Promise<OutletSettlement[]> {
    const rows = await this.db.execute<SettlementRow>(sql`
      SELECT ${COLUMNS} FROM reward.outlet_settlement s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       WHERE s.business_id::text = ${businessId}
       ORDER BY s.period_start DESC, o.name LIMIT ${OUTLET_SETTLEMENT_LIMIT}`);
    return rows.rows.map(toView);
  }

  async listForStaff(state?: OutletSettlementState): Promise<StaffOutletSettlement[]> {
    const rows = await this.db.execute<SettlementRow>(sql`
      SELECT ${COLUMNS} FROM reward.outlet_settlement s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       ${state === undefined ? sql`` : sql`WHERE s.state = ${state}`}
       ORDER BY s.period_start DESC, o.name LIMIT ${OUTLET_SETTLEMENT_LIMIT}`);
    return rows.rows.map((row) => ({ ...toView(row), businessId: row.business_id }));
  }

  // --- closing a week -----------------------------------------------------

  /** Closes every finished week that still has captured spends not in a settlement. Safe to repeat. */
  async closeDue(now: Date = new Date()): Promise<number> {
    const cutoff = new Date(now.getTime() - CLOSE_GRACE_MS);
    const due = await this.db.execute<{ outlet_id: string; period_start: Date }>(sql`
      SELECT DISTINCT s.outlet_id,
             (date_trunc('week', s.captured_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') AS period_start
        FROM reward.outlet_spend s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       WHERE s.state = 'captured' AND s.settlement_id IS NULL AND o.region = 'AU'
         AND (date_trunc('week', s.captured_at AT TIME ZONE 'UTC') AT TIME ZONE 'UTC') + interval '7 days' <= ${cutoff}
       ORDER BY 2, 1`);
    let created = 0;
    for (const { outlet_id: outletId, period_start: start } of due.rows) {
      if (await this.closeOne(outletId, new Date(start))) created += 1;
    }
    return created;
  }

  private async closeOne(outletId: string, start: Date): Promise<boolean> {
    const end = new Date(start.getTime() + WEEK_MS);
    return this.db.transaction(async (tx) => {
      // The outlet row first: two jobs closing the same outlet queue here, and the loser finds nothing left.
      const outlet = await tx.execute<{ business_id: string; region: string; currency: Currency }>(
        sql`SELECT business_id::text AS business_id, region, currency FROM reward.partner_outlet
             WHERE id = ${outletId} FOR UPDATE`,
      );
      const o = outlet.rows[0];
      if (o === undefined || o.region !== "AU") return false;
      const spends = await tx.execute<{ cash_minor: string; uplift_minor: string }>(sql`
        SELECT cash_minor, uplift_minor FROM reward.outlet_spend
         WHERE outlet_id = ${outletId} AND state = 'captured' AND settlement_id IS NULL
           AND captured_at >= ${start} AND captured_at < ${end} FOR UPDATE`);
      if (spends.rows.length === 0) return false;
      const spend = spends.rows.reduce((total, r) => total + Number(r.cash_minor), 0);
      const uplift = spends.rows.reduce((total, r) => total + Number(r.uplift_minor), 0);
      const inserted = await tx.execute<{ id: string }>(sql`
        INSERT INTO reward.outlet_settlement (outlet_id, business_id, region, currency, period_start, period_end,
                                               spend_minor, uplift_minor, total_minor)
        VALUES (${outletId}, ${o.business_id}, 'AU', ${o.currency}, ${start}, ${end}, ${spend}, ${uplift}, ${spend + uplift})
        ON CONFLICT (outlet_id, period_start) DO NOTHING RETURNING id`);
      let settlementId = inserted.rows[0]?.id;
      if (settlementId === undefined) {
        // A late spend for a week already closed: it joins that settlement while it is still open.
        const open = await tx.execute<{ id: string }>(sql`
          UPDATE reward.outlet_settlement
             SET spend_minor = spend_minor + ${spend}, uplift_minor = uplift_minor + ${uplift},
                 total_minor = total_minor + ${spend + uplift}
           WHERE outlet_id = ${outletId} AND period_start = ${start} AND state = 'open' RETURNING id`);
        settlementId = open.rows[0]?.id;
        if (settlementId === undefined) {
          this.logger.warn(
            `outlet ${outletId}: late spends for a settled week ${start.toISOString()} left unsettled`,
          );
          return false;
        }
      }
      await tx.execute(sql`
        UPDATE reward.outlet_spend SET settlement_id = ${settlementId}
         WHERE outlet_id = ${outletId} AND state = 'captured' AND settlement_id IS NULL
           AND captured_at >= ${start} AND captured_at < ${end}`);
      return inserted.rows[0] !== undefined;
    });
  }

  // --- approval and transfer --------------------------------------------------

  /** Finance approves; the transfer is attempted at once. Repeating it on a paid settlement changes nothing. */
  async approve(
    settlementId: string,
    approvedBy: string,
  ): Promise<StaffOutletSettlement | SettlementRefusal> {
    const moved = await this.db.execute<{ id: string }>(sql`
      UPDATE reward.outlet_settlement
         SET state = 'approved', approved_by = coalesce(approved_by, ${approvedBy}),
             approved_at = coalesce(approved_at, now()), failure_reason = NULL
       WHERE id = ${settlementId} AND state IN ('open', 'failed', 'account_needed', 'approved')
       RETURNING id`);
    if (moved.rows.length > 0) await this.attempt(settlementId);
    const row = await this.staffRow(settlementId);
    return row ?? "settlement_not_found";
  }

  private async staffRow(settlementId: string): Promise<StaffOutletSettlement | null> {
    const rows = await this.db.execute<SettlementRow>(sql`
      SELECT ${COLUMNS} FROM reward.outlet_settlement s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       WHERE s.id = ${settlementId}`);
    const row = rows.rows[0];
    return row === undefined ? null : { ...toView(row), businessId: row.business_id };
  }

  /**
   * One approved settlement's transfer, under its row lock (SKIP LOCKED: a second caller skips it)
   * and held across the driver call, so two sweeps never call the driver for the same row.
   */
  async attempt(settlementId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const locked = await tx.execute<{
        id: string;
        business_id: string;
        currency: Currency;
        total_minor: string;
      }>(sql`
        SELECT id, business_id::text AS business_id, currency, total_minor FROM reward.outlet_settlement
         WHERE id = ${settlementId} AND approved_at IS NOT NULL AND state IN ('approved', 'account_needed', 'failed')
           FOR UPDATE SKIP LOCKED`);
      const row = locked.rows[0];
      if (row === undefined) return;
      const account = await tx.execute<{ account_ref: string }>(sql`
        SELECT account_ref FROM payment.connected_account
         WHERE owner_kind = 'business' AND owner_id::text = ${row.business_id} AND provider = ${this.driver().provider}`);
      const accountRef = account.rows[0]?.account_ref;
      const ready = accountRef === undefined ? null : await this.driver().getAccount(accountRef);
      if (
        accountRef === undefined ||
        ready === null ||
        ready.isErr() ||
        !(ready.value.chargesEnabled && ready.value.payoutsEnabled)
      ) {
        await tx.execute(sql`UPDATE reward.outlet_settlement SET state = 'account_needed', failure_reason = NULL
                              WHERE id = ${row.id}`);
        return;
      }
      const transfer = await this.driver().transfer({
        amountMinor: Number(row.total_minor),
        currency: row.currency,
        accountRef,
        reference: `outlet-settlement:${row.id}`,
        idempotencyKey: `outlet-settlement:${row.id}`,
      });
      if (transfer.isErr()) return this.onFailure(tx, row.id, transfer.error);
      await tx.execute(sql`UPDATE reward.outlet_settlement
                              SET state = 'paid', transfer_ref = ${transfer.value.transferRef}, paid_at = now(),
                                  failure_reason = NULL
                            WHERE id = ${row.id}`);
    });
  }

  /** A declined transfer is `failed`; a call that may have gone through stays `approved` and is repeated. */
  private async onFailure(
    tx: Pick<AppDb, "execute">,
    id: string,
    failure: BoundaryFailure,
  ): Promise<void> {
    if (failure.mayHaveSucceeded || failure.kind !== "declined") {
      this.logger.warn(`outlet settlement ${id}: ${failure.kind}, retried next sweep`);
      await tx.execute(
        sql`UPDATE reward.outlet_settlement SET state = 'approved' WHERE id = ${id}`,
      );
      return;
    }
    await tx.execute(sql`UPDATE reward.outlet_settlement SET state = 'failed', failure_reason = ${failure.detail.slice(0, 200)}
                          WHERE id = ${id}`);
  }

  /** The periodic pass: close finished weeks, then move every approved settlement one step. */
  async sweep(now: Date = new Date()): Promise<number> {
    await this.closeDue(now);
    const waiting = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM reward.outlet_settlement
       WHERE approved_at IS NOT NULL AND state IN ('approved', 'account_needed')
       ORDER BY created_at LIMIT ${SWEEP_BATCH}`);
    for (const { id } of waiting.rows) await this.attempt(id);
    return waiting.rows.length;
  }

  /** `account.updated`: the business may be ready now; retry what waited for it (and what failed). */
  async retryForAccount(accountRef: string): Promise<void> {
    const owner = await this.db.execute<{ owner_id: string }>(sql`
      SELECT owner_id::text AS owner_id FROM payment.connected_account
       WHERE account_ref = ${accountRef} AND owner_kind = 'business'`);
    const businessId = owner.rows[0]?.owner_id;
    if (businessId === undefined) return;
    const waiting = await this.db.execute<{ id: string }>(sql`
      SELECT id FROM reward.outlet_settlement
       WHERE business_id::text = ${businessId} AND approved_at IS NOT NULL AND state IN ('account_needed', 'failed')
       ORDER BY created_at`);
    for (const { id } of waiting.rows) await this.attempt(id);
  }

  private async sweepQuietly(): Promise<void> {
    try {
      await this.sweep();
    } catch (error) {
      this.logger.error(
        `outlet settlement sweep failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }
  }
}
