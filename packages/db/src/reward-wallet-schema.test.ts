import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * docs/16 AA, migrations 20261207090000 and 20261207100000: the funded-pool
 * rule and its reconciliation rows, the wider cash ledger, the business-funded
 * outlet uplift, trades and the prize vault, against real Postgres as the app.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `rwl-${RUN}-${String(n)}`;

let app: pg.Pool;
let owner: pg.Pool;
let campaign: { id: string; region: "AU" | "ID" };
let currency: string;

async function codeOf(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "no-code";
  }
}

beforeAll(async () => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
  const { rows } = await owner.query<{ id: string; region: "AU" | "ID" }>(
    `SELECT id, region FROM campaign.campaigns
      WHERE id NOT IN (SELECT campaign_id FROM reward.campaign_basket) ORDER BY id DESC LIMIT 1`,
  );
  campaign = rows[0]!;
  currency = campaign.region === "AU" ? "AUD" : "IDR";
});

afterAll(async () => {
  await owner.query(`DELETE FROM reward.trade_audit WHERE actor LIKE $1`, [`rwl-${RUN}-%`]);
  await owner.query(
    `DELETE FROM reward.trade_offer WHERE item_title = 'Hamper' AND holding_id IN
       (SELECT id FROM reward.holding WHERE external_ref = $1)`,
    [`hp-${RUN}`],
  );
  await owner.query(`DELETE FROM reward.holding WHERE external_ref = $1`, [`hp-${RUN}`]);
  await owner.query(`DELETE FROM reward.campaign_basket WHERE campaign_id = $1`, [campaign.id]);
  await owner.query(`DELETE FROM reward.outlet_spend WHERE user_id LIKE $1`, [`rwl-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.partner_outlet WHERE name LIKE $1`, [`rwl-${RUN}%`]);
  await owner.query(`DELETE FROM reward.holding WHERE user_id LIKE $1`, [`rwl-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.cash_sim_entry WHERE user_id LIKE $1`, [`rwl-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.cash_request WHERE user_id LIKE $1`, [`rwl-${RUN}-%`]);
  await app.end();
  await owner.end();
});

describe("the cash pool", () => {
  it("pays nothing before the deposit settles, and logs every movement once", async () => {
    await app.query(
      `INSERT INTO reward.campaign_basket (campaign_id, region, cash_currency, cash_deposit_minor, cash_per_viewer_minor)
       VALUES ($1, $2, $3, 1000, 100)`,
      [campaign.id, campaign.region, currency],
    );
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.campaign_basket SET cash_paid_minor = 100 WHERE campaign_id = $1`,
          [campaign.id],
        ),
      ),
    ).toBe("23514");
    await app.query(
      `UPDATE reward.campaign_basket SET deposit_paid_at = now(), deposit_rail_ref = 'cashsim_dep_1', cash_paid_minor = 100
        WHERE campaign_id = $1`,
      [campaign.id],
    );
    const event = (kind: string, ref: string | null, ext: string) =>
      app.query(
        `INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, rail_ref, external_ref)
         VALUES ($1, $2, $3, $4, 100, $5, $6)`,
        [campaign.id, campaign.region, currency, kind, ref, ext],
      );
    await event("payout", null, `pe-${RUN}-1`);
    expect(await codeOf(event("payout", null, `pe-${RUN}-1`))).toBe("23505");
    expect(await codeOf(event("refund", null, `pe-${RUN}-2`))).toBe("23514");
    expect(
      await codeOf(
        app.query(`DELETE FROM reward.cash_pool_event WHERE campaign_id = $1`, [campaign.id]),
      ),
    ).toBe("42501");
  });
});

describe("the cash ledger's wider kinds", () => {
  it("keeps every kind's sign", async () => {
    const insert = (kind: string, amount: number, n: number) =>
      app.query(
        `INSERT INTO reward.cash_sim_entry (user_id, region, currency, amount_minor, kind, external_ref)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [user(1), campaign.region, currency, amount, kind, `ce-${RUN}-${String(n)}`],
      );
    await insert("top_up", 500, 1);
    await insert("cash_out", -500, 2);
    await insert("outlet_spend", -100, 3);
    await insert("trade_in", 100, 4);
    expect(await codeOf(insert("cash_out", 500, 5))).toBe("23514");
    expect(await codeOf(insert("top_up", -500, 6))).toBe("23514");
    expect(await codeOf(insert("payout", 500, 7))).toBe("23514");
  });

  it("only knows a paid request as settled, and only a cash-out as identity-checked", async () => {
    const request = (
      direction: string,
      check: string,
      state = "pending",
      settled: string | null = null,
    ) =>
      app.query(
        `INSERT INTO reward.cash_request (user_id, region, currency, direction, amount_minor, identity_check, state, settles_at, settled_at)
         VALUES ($1, $2, $3, $4, 1000, $5, $6, now(), $7)`,
        [user(2), campaign.region, currency, direction, check, state, settled],
      );
    await request("cash_out", "passed");
    await request("top_up", "not_needed", "paid", new Date().toISOString());
    expect(await codeOf(request("cash_out", "not_needed"))).toBe("23514");
    expect(await codeOf(request("top_up", "not_needed", "paid"))).toBe("23514");
  });
});

describe("partner outlets", () => {
  it("never funds more uplift than the business's budget", async () => {
    const { rows } = await app.query<{ id: string }>(
      `INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency, uplift_budget_minor)
       VALUES ($1, $2, $3, 'Test', 10000, $4, 500) RETURNING id`,
      [campaign.region, randomUUID(), `rwl-${RUN} outlet`, currency],
    );
    const id = rows[0]!.id;
    expect(
      await codeOf(
        app.query(`UPDATE reward.partner_outlet SET uplift_spent_minor = 501 WHERE id = $1`, [id]),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.outlet_spend (outlet_id, user_id, region, currency, cash_minor, uplift_minor, code_hash, expires_at)
           VALUES ($1, $2, $3, $4, 100, 101, $5, now() + interval '15 minutes')`,
          [id, user(3), campaign.region, currency, `h-${RUN}`],
        ),
      ),
    ).toBe("23514");
  });
});

describe("trades and the prize vault", () => {
  it("allows one open offer per item, never to self, and steps only prizes", async () => {
    const { rows } = await app.query<{ id: string }>(
      `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref, claim_step)
       VALUES ($1, $2, 'prize', 'biz', 'Hamper', 1, $3, 'to_claim') RETURNING id`,
      [user(4), campaign.region, `hp-${RUN}`],
    );
    const holding = rows[0]!.id;
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref, claim_step)
           VALUES ($1, $2, 'freebie', 'biz', 'Coffee', 1, $3, 'to_claim')`,
          [user(4), campaign.region, `hf-${RUN}`],
        ),
      ),
    ).toBe("23514");
    const offer = (to: string) =>
      app.query(
        `INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, holding_id, item_title, expires_at)
         VALUES ($1, $2, $3, 'prize', $4, 'Hamper', now() + interval '7 days')`,
        [campaign.region, user(4), to, holding],
      );
    expect(await codeOf(offer(user(4)))).toBe("23514");
    await offer(user(5));
    expect(await codeOf(offer(user(6)))).toBe("23505");

    const erased = await app.query<{ n: number }>(`SELECT platform.erase_reward_subject($1) AS n`, [
      user(4),
    ]);
    expect(erased.rows[0]?.n).toBeGreaterThan(0);
    const left = await owner.query<{ from_user: string; state: string }>(
      `SELECT from_user, state FROM reward.trade_offer WHERE holding_id = $1`,
      [holding],
    );
    expect(left.rows[0]?.from_user.startsWith("erased:")).toBe(true);
    expect(left.rows[0]?.state).toBe("cancelled");
  });
});
