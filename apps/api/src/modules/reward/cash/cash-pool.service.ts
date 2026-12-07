import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from "@nestjs/common";
import { sql } from "drizzle-orm";
import { isCurrency } from "@yourtal/contracts/money/currency";
import {
  cashPoolLedgerSchema,
  poolReconciles,
  type CashPoolEventKind,
  type CashPoolLedger,
} from "@yourtal/contracts/reward/cash-pool";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import { REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { CASH_RAIL, type CashRail } from "./simulated-cash-rail";

export type CashPoolError =
  "campaign_not_found" | "no_cash_pool" | "cash_sim_disabled" | "deposit_already_paid";

type PoolRow = {
  campaign_id: string;
  region: string;
  cash_currency: string | null;
  cash_deposit_minor: string;
  cash_paid_minor: string;
  cash_refunded_minor: string;
  deposit_paid_at: Date | null;
  deposit_rail_ref: string | null;
  settled_at: Date | null;
};

const SWEEP_MS = 5 * 60_000;

/**
 * A campaign's cash pool over its life (docs/16 AA2): the deposit through the
 * simulated rail, the reconciliation rows, and the refund of what is left
 * when the campaign ends (a sweep, like the auction close). Only while the
 * cash simulation runs.
 */
@Injectable()
export class CashPoolService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(CashPoolService.name);
  private timer: NodeJS.Timeout | null = null;

  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(CASH_RAIL) private readonly rail: CashRail,
    @Inject(REWARD_CASH_SIM_ENABLED) private readonly cashSimEnabled: boolean,
  ) {}

  onModuleInit(): void {
    // Tests drive the sweep themselves.
    if (!this.cashSimEnabled || process.env["VITEST"] !== undefined) return;
    this.timer = setInterval(() => void this.refundEndedQuietly(), SWEEP_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer !== null) clearInterval(this.timer);
  }

  async ledger(businessId: string, campaignId: string): Promise<CashPoolLedger | CashPoolError> {
    if (!this.cashSimEnabled) return "cash_sim_disabled";
    const pool = await this.poolOf(this.db, businessId, campaignId);
    if (pool === "campaign_not_found" || pool === null) return pool ?? "no_cash_pool";
    return this.view(pool);
  }

  /** Pays the deposit through the simulated rail; once, ever. */
  async payDeposit(
    businessId: string,
    campaignId: string,
  ): Promise<CashPoolLedger | CashPoolError> {
    if (!this.cashSimEnabled) return "cash_sim_disabled";
    const outcome = await this.db.transaction(async (tx) => {
      const pool = await this.poolOf(tx, businessId, campaignId, true);
      if (pool === "campaign_not_found" || pool === null) return pool ?? "no_cash_pool";
      if (pool.deposit_paid_at !== null) return "deposit_already_paid" as const;
      const currency = pool.cash_currency ?? "";
      const amount = Number(pool.cash_deposit_minor);
      const ref = await this.rail.settle("deposit", amount, currency);
      await tx.execute(sql`UPDATE reward.campaign_basket SET deposit_paid_at = now(), deposit_rail_ref = ${ref}
                            WHERE campaign_id = ${campaignId}`);
      await tx.execute(sql`
        INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, rail_ref, external_ref)
        VALUES (${campaignId}, ${pool.region}, ${currency}, 'deposit', ${amount}, ${ref}, ${`deposit:${campaignId}`})`);
      return "paid" as const;
    });
    if (outcome !== "paid") return outcome;
    return this.ledger(businessId, campaignId);
  }

  /**
   * Refunds deposit − paid for every funded pool whose campaign has ended
   * (state `ended`, or past its end date), once: `settled_at` closes the pool
   * under its row lock, so a delivery in flight either lands first or pays nothing.
   */
  async refundEnded(now: Date = new Date()): Promise<number> {
    if (!this.cashSimEnabled) return 0;
    const due = await this.db.execute<{ campaign_id: string }>(sql`
      SELECT b.campaign_id FROM reward.campaign_basket b JOIN campaign.campaigns c ON c.id = b.campaign_id
       WHERE b.deposit_paid_at IS NOT NULL AND b.settled_at IS NULL
         AND (c.lifecycle_state = 'ended' OR c.ends_at <= ${now})`);
    let refunded = 0;
    for (const { campaign_id: campaignId } of due.rows) {
      const done = await this.db.transaction(async (tx) => {
        const locked = await tx.execute<PoolRow>(sql`
          SELECT campaign_id, region, cash_currency, cash_deposit_minor, cash_paid_minor, cash_refunded_minor,
                 deposit_paid_at, deposit_rail_ref, settled_at
            FROM reward.campaign_basket WHERE campaign_id = ${campaignId} FOR UPDATE`);
        const pool = locked.rows[0];
        if (pool === undefined || pool.settled_at !== null) return false;
        const left =
          Number(pool.cash_deposit_minor) -
          Number(pool.cash_paid_minor) -
          Number(pool.cash_refunded_minor);
        if (left > 0) {
          const currency = pool.cash_currency ?? "";
          const ref = await this.rail.settle("refund", left, currency);
          await tx.execute(sql`
            INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, rail_ref, external_ref)
            VALUES (${campaignId}, ${pool.region}, ${currency}, 'refund', ${left}, ${ref}, ${`refund:${campaignId}`})`);
        }
        await tx.execute(sql`UPDATE reward.campaign_basket
                                SET cash_refunded_minor = cash_refunded_minor + ${Math.max(0, left)},
                                    settled_at = ${now}, updated_at = now()
                              WHERE campaign_id = ${campaignId}`);
        return true;
      });
      if (done) refunded += 1;
    }
    return refunded;
  }

  private async refundEndedQuietly(): Promise<void> {
    try {
      const n = await this.refundEnded();
      if (n > 0) this.logger.log(`refunded ${String(n)} ended campaign cash pool(s)`);
    } catch (error) {
      this.logger.error(
        `cash refund sweep failed: ${error instanceof Error ? error.message : "unknown"}`,
      );
    }
  }

  private async poolOf(
    db: Pick<AppDb, "execute">,
    businessId: string,
    campaignId: string,
    lock = false,
  ): Promise<PoolRow | null | "campaign_not_found"> {
    const campaign = await db.execute<{ id: string }>(
      sql`SELECT id FROM campaign.campaigns WHERE id = ${campaignId} AND business_id::text = ${businessId}`,
    );
    if (campaign.rows.length === 0) return "campaign_not_found";
    const rows = await db.execute<PoolRow>(sql`
      SELECT campaign_id, region, cash_currency, cash_deposit_minor, cash_paid_minor, cash_refunded_minor,
             deposit_paid_at, deposit_rail_ref, settled_at
        FROM reward.campaign_basket
       WHERE campaign_id = ${campaignId} AND cash_currency IS NOT NULL AND cash_deposit_minor > 0
       ${lock ? sql`FOR UPDATE` : sql``}`);
    return rows.rows[0] ?? null;
  }

  private async view(pool: PoolRow): Promise<CashPoolLedger> {
    const events = await this.db.execute<{
      kind: CashPoolEventKind;
      amount_minor: string;
      rail_ref: string | null;
      created_at: Date;
    }>(sql`SELECT kind, amount_minor, rail_ref, created_at FROM reward.cash_pool_event
            WHERE campaign_id = ${pool.campaign_id} ORDER BY created_at, id`);
    const rows = events.rows.map((e) => ({
      kind: e.kind,
      amountMinor: Number(e.amount_minor),
      railRef: e.rail_ref,
      at: new Date(e.created_at).toISOString(),
    }));
    const deposit = Number(pool.cash_deposit_minor);
    const paid = Number(pool.cash_paid_minor);
    const refunded = Number(pool.cash_refunded_minor);
    const depositPaid = pool.deposit_paid_at !== null;
    if (pool.cash_currency === null || !isCurrency(pool.cash_currency)) {
      throw new Error("reward.campaign_basket: a cash pool without a currency");
    }
    return cashPoolLedgerSchema.parse({
      campaignId: pool.campaign_id,
      currency: pool.cash_currency,
      depositState: depositPaid ? "paid" : "unpaid",
      depositMinor: deposit,
      paidOutMinor: paid,
      refundedMinor: refunded,
      heldMinor: depositPaid ? Math.max(0, deposit - paid - refunded) : 0,
      settled: pool.settled_at !== null,
      reconciled: poolReconciles(
        { depositMinor: deposit, paidMinor: paid, refundedMinor: refunded, depositPaid },
        rows,
      ),
      simulated: true,
      events: rows,
    });
  }
}
