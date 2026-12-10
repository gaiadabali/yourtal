import { createHash, randomInt } from "node:crypto";
import { sql } from "drizzle-orm";
import {
  OUTLET_SPEND_TTL_MINUTES,
  partnerOutletSchema,
  upliftMinor,
  type CounterOutletSpendResult,
  type OutletFunding,
  type OutletSpendState,
  type OutletSpendView,
  type PartnerOutlet,
} from "@yourtal/contracts/reward/partner-outlet";
import type { Region } from "@yourtal/contracts/region";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type { WalletTermsService } from "../terms/wallet-terms.service";
import { cashBalance, lockMemberCash, writeCashEntry } from "../cash/cash-book";

export type OutletSpendError =
  | "terms_not_accepted"
  | "outlet_not_found"
  | "insufficient_cash"
  | "spend_not_found"
  | "spend_expired"
  | "spend_not_open";

type OutletRow = {
  id: string;
  region: Region;
  business_id: string;
  name: string;
  district: string;
  uplift_bps: number;
  currency: string;
  uplift_budget_minor: string;
  uplift_spent_minor: string;
};

type SpendRow = {
  id: string;
  outlet_id: string;
  outlet_name: string;
  business_id: string;
  user_id: string;
  region: string;
  currency: string;
  cash_minor: string;
  uplift_minor: string;
  state: OutletSpendState;
  expires_at: Date;
  created_at: Date;
  captured_at: Date | null;
};

// No 0/O or 1/I: read aloud or typed at a busy counter.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 10;

export const hashCode = (code: string): string =>
  createHash("sha256").update(code.trim().toUpperCase()).digest("hex");

export function newCode(): string {
  let code = "";
  for (let i = 0; i < CODE_LENGTH; i += 1)
    code += CODE_ALPHABET.charAt(randomInt(CODE_ALPHABET.length));
  return code;
}

const budgetLeft = (
  outlet: Pick<OutletRow, "uplift_budget_minor" | "uplift_spent_minor">,
): number => Math.max(0, Number(outlet.uplift_budget_minor) - Number(outlet.uplift_spent_minor));

function funding(currency: string, cash: number, uplift: number): OutletFunding {
  return {
    currency: currency as OutletFunding["currency"],
    memberCashMinor: cash as OutletFunding["memberCashMinor"],
    businessUpliftMinor: uplift as OutletFunding["businessUpliftMinor"],
    counterValueMinor: (cash + uplift) as OutletFunding["counterValueMinor"],
  };
}

const SPEND_COLUMNS = sql`s.id, s.outlet_id, o.name AS outlet_name, o.business_id::text AS business_id, s.user_id,
  s.region, s.currency, s.cash_minor, s.uplift_minor, s.state, s.expires_at, s.created_at, s.captured_at`;

/**
 * Spending cash at a partner outlet (docs/16 AA4). The member makes a
 * one-time code for an amount; a paired counter device of the outlet's
 * business looks it up and captures it, like a voucher. The member's cash
 * and the business's uplift move only at capture, each under its own lock,
 * so the funding lines shown at the counter are the ones that land.
 * Plain class, so the wallet (campaign pool) and the counter (devices pool)
 * share one implementation without importing each other's modules.
 */
export class OutletSpends {
  /** `terms` is the wallet terms gate (WP1-T9); the counter's copy never creates a spend, so it has none. */
  constructor(
    private readonly db: AppDb,
    private readonly terms?: Pick<WalletTermsService, "gate">,
  ) {}

  async listOutlets(region: Region): Promise<PartnerOutlet[]> {
    const rows = await this.db.execute<OutletRow>(sql`
      SELECT id, region, business_id::text AS business_id, name, district, uplift_bps, currency,
             uplift_budget_minor, uplift_spent_minor
        FROM reward.partner_outlet WHERE region = ${region} AND active ORDER BY name`);
    return rows.rows.map((row) =>
      partnerOutletSchema.parse({
        outletId: row.id,
        region: row.region,
        businessId: row.business_id,
        name: row.name,
        district: row.district,
        upliftBps: row.uplift_bps,
        currency: row.currency,
        upliftBudgetLeftMinor: budgetLeft(row),
      }),
    );
  }

  async create(
    userId: string,
    region: Region,
    outletId: string,
    amountMinor: number,
    now: Date = new Date(),
  ): Promise<OutletSpendView | OutletSpendError> {
    const blocked = await this.terms?.gate(userId, "outlets");
    if (blocked) return blocked;
    const outlets = await this.db.execute<OutletRow>(sql`
      SELECT id, region, business_id::text AS business_id, name, district, uplift_bps, currency,
             uplift_budget_minor, uplift_spent_minor
        FROM reward.partner_outlet WHERE id = ${outletId} AND region = ${region} AND active`);
    const outlet = outlets.rows[0];
    if (outlet === undefined) return "outlet_not_found";
    const balance = await cashBalance(this.db, userId, now.getTime());
    if (balance.availableMinor < amountMinor) return "insufficient_cash";
    const code = newCode();
    const uplift = upliftMinor(amountMinor, outlet.uplift_bps, budgetLeft(outlet));
    const expiresAt = new Date(now.getTime() + OUTLET_SPEND_TTL_MINUTES * 60_000);
    const inserted = await this.db.execute<{ id: string; created_at: Date }>(sql`
      INSERT INTO reward.outlet_spend (outlet_id, user_id, region, currency, cash_minor, uplift_minor, code_hash, expires_at)
      VALUES (${outlet.id}, ${userId}, ${region}, ${outlet.currency}, ${amountMinor}, ${uplift}, ${hashCode(code)}, ${expiresAt})
      RETURNING id, created_at`);
    const row = inserted.rows[0];
    if (row === undefined) throw new Error("reward.outlet_spend insert returned nothing");
    return {
      spendId: row.id,
      outletId: outlet.id,
      outletName: outlet.name,
      state: "issued",
      funding: funding(outlet.currency, amountMinor, uplift),
      code,
      expiresAt: expiresAt.toISOString(),
      createdAt: new Date(row.created_at).toISOString(),
      capturedAt: null,
      simulated: true,
    };
  }

  async listForMember(userId: string, now: Date = new Date()): Promise<OutletSpendView[]> {
    const rows = await this.db.execute<SpendRow>(sql`
      SELECT ${SPEND_COLUMNS} FROM reward.outlet_spend s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       WHERE s.user_id = ${userId} ORDER BY s.created_at DESC LIMIT 50`);
    return rows.rows.map((row) => toView(row, now));
  }

  /** The counter's preview: no money moves. Only the outlet's own business sees its codes. */
  async lookup(
    businessId: string,
    code: string,
    now: Date = new Date(),
  ): Promise<CounterOutletSpendResult | OutletSpendError> {
    const row = await this.byCode(this.db, businessId, code);
    if (row === null) return "spend_not_found";
    const view = toView(row, now);
    if (view.state === "expired") return "spend_expired";
    return {
      spendId: row.id,
      outletName: row.outlet_name,
      state: view.state,
      funding: view.funding,
    };
  }

  /**
   * Captures a spend once: the member's cash comes off (if it is still
   * there) and the business's uplift is drawn from its budget (capped by
   * what is left). A replay of a captured code answers the same result.
   */
  async capture(
    businessId: string,
    deviceId: string,
    code: string,
    now: Date = new Date(),
  ): Promise<CounterOutletSpendResult | OutletSpendError> {
    const found = await this.byCode(this.db, businessId, code);
    if (found === null) return "spend_not_found";
    return this.db.transaction(async (tx) => {
      await lockMemberCash(tx, found.user_id);
      const locked = await tx.execute<SpendRow>(sql`
        SELECT ${SPEND_COLUMNS} FROM reward.outlet_spend s JOIN reward.partner_outlet o ON o.id = s.outlet_id
         WHERE s.id = ${found.id} FOR UPDATE OF s, o`);
      const spend = locked.rows[0];
      if (spend === undefined) return "spend_not_found";
      if (spend.state === "captured") return result(spend, now);
      if (spend.state !== "issued") return "spend_not_open";
      if (new Date(spend.expires_at).getTime() <= now.getTime()) {
        await tx.execute(
          sql`UPDATE reward.outlet_spend SET state = 'expired' WHERE id = ${spend.id}`,
        );
        return "spend_expired";
      }
      const cash = Number(spend.cash_minor);
      const balance = await cashBalance(tx, spend.user_id, now.getTime());
      if (balance.availableMinor < cash) return "insufficient_cash";
      const outlet = await tx.execute<
        Pick<OutletRow, "uplift_budget_minor" | "uplift_spent_minor">
      >(
        sql`SELECT uplift_budget_minor, uplift_spent_minor FROM reward.partner_outlet WHERE id = ${spend.outlet_id}`,
      );
      const uplift = Math.min(
        Number(spend.uplift_minor),
        outlet.rows[0] ? budgetLeft(outlet.rows[0]) : 0,
      );
      await writeCashEntry(tx, {
        userId: spend.user_id,
        region: spend.region,
        currency: spend.currency,
        amountMinor: -cash,
        kind: "outlet_spend",
        externalRef: `outlet-spend:${spend.id}`,
        label: spend.outlet_name,
      });
      await tx.execute(sql`UPDATE reward.partner_outlet SET uplift_spent_minor = uplift_spent_minor + ${uplift}
                            WHERE id = ${spend.outlet_id}`);
      const captured = await tx.execute<{ captured_at: Date }>(sql`
        UPDATE reward.outlet_spend SET state = 'captured', captured_at = ${now}, device_id = ${deviceId},
                                       uplift_minor = ${uplift}
         WHERE id = ${spend.id} RETURNING captured_at`);
      return result(
        {
          ...spend,
          state: "captured",
          uplift_minor: String(uplift),
          captured_at: captured.rows[0]?.captured_at ?? now,
        },
        now,
      );
    });
  }

  private async byCode(
    db: Pick<AppDb, "execute">,
    businessId: string,
    code: string,
  ): Promise<SpendRow | null> {
    const rows = await db.execute<SpendRow>(sql`
      SELECT ${SPEND_COLUMNS} FROM reward.outlet_spend s JOIN reward.partner_outlet o ON o.id = s.outlet_id
       WHERE s.code_hash = ${hashCode(code)} AND o.business_id::text = ${businessId}`);
    return rows.rows[0] ?? null;
  }
}

function toView(row: SpendRow, now: Date): OutletSpendView {
  const expired = row.state === "issued" && new Date(row.expires_at).getTime() <= now.getTime();
  return {
    spendId: row.id,
    outletId: row.outlet_id,
    outletName: row.outlet_name,
    state: expired ? "expired" : row.state,
    funding: funding(row.currency, Number(row.cash_minor), Number(row.uplift_minor)),
    expiresAt: new Date(row.expires_at).toISOString(),
    createdAt: new Date(row.created_at).toISOString(),
    capturedAt: row.captured_at === null ? null : new Date(row.captured_at).toISOString(),
    simulated: true,
  };
}

function result(row: SpendRow, now: Date): CounterOutletSpendResult {
  const view = toView(row, now);
  return { spendId: row.id, outletName: row.outlet_name, state: view.state, funding: view.funding };
}
