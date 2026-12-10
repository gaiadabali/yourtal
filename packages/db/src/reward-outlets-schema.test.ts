import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * WP2-T1, migration 20261210200000: the uplift line on a campaign's pool, outlet settlements and
 * swaps, against real Postgres as the app. Borrows one seeded campaign for the basket's foreign key.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `rou-${RUN}-${String(n)}`;
const BIZ = randomUUID();

let app: pg.Pool;
let owner: pg.Pool;
let campaign: { id: string; region: "AU" | "ID" };
let outletId: string;

async function codeOf(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "no-code";
  }
}

const currencyOf = (region: "AU" | "ID"): string => (region === "AU" ? "AUD" : "IDR");

async function holdingFor(userId: string, ref: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref)
     VALUES ($1, 'AU', 'freebie', 'biz-rou', 'Sample', 1, $2) RETURNING id`,
    [userId, ref],
  );
  return rows[0]!.id;
}

async function swapOffer(from: string, to: string, holdingId: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, holding_id, item_title, expires_at, swap)
     VALUES ('AU', $1, $2, 'freebie', $3, 'Sample', now() + interval '1 day', true) RETURNING id`,
    [from, to, holdingId],
  );
  return rows[0]!.id;
}

beforeAll(async () => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
  const { rows } = await owner.query<{ id: string; region: "AU" | "ID" }>(
    `SELECT id, region FROM campaign.campaigns
      WHERE id NOT IN (SELECT campaign_id FROM reward.campaign_basket) ORDER BY id DESC LIMIT 1`,
  );
  campaign = rows[0]!;
  const outlet = await owner.query<{ id: string }>(
    `INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency)
     VALUES ('AU', $1, $2, 'Fitzroy', 5000, 'AUD') RETURNING id`,
    [BIZ, `Outlet ${RUN}`],
  );
  outletId = outlet.rows[0]!.id;
});

afterAll(async () => {
  const like = `rou-${RUN}-%`;
  await owner.query(`DELETE FROM reward.cash_pool_event WHERE campaign_id = $1`, [campaign.id]);
  await owner.query(
    `DELETE FROM reward.trade_counter WHERE offer_id IN (SELECT id FROM reward.trade_offer WHERE from_user LIKE $1)`,
    [like],
  );
  await owner.query(
    `DELETE FROM reward.trade_audit WHERE offer_id IN (SELECT id FROM reward.trade_offer WHERE from_user LIKE $1)`,
    [like],
  );
  await owner.query(`DELETE FROM reward.trade_offer WHERE from_user LIKE $1`, [like]);
  await owner.query(`DELETE FROM reward.holding WHERE user_id LIKE $1`, [like]);
  await owner.query(`DELETE FROM reward.outlet_settlement WHERE business_id = $1`, [BIZ]);
  await owner.query(`DELETE FROM reward.partner_outlet WHERE business_id = $1`, [BIZ]);
  await owner.query(`DELETE FROM reward.campaign_basket WHERE campaign_id = $1`, [campaign.id]);
  await app.end();
  await owner.end();
});

describe("the uplift line on reward.campaign_basket", () => {
  it("is zero by default, never overspent, and never funded before the deposit is paid", async () => {
    await app.query(
      `INSERT INTO reward.campaign_basket (campaign_id, region, cash_currency, cash_deposit_minor, cash_per_viewer_minor)
       VALUES ($1, $2, $3, 1000, 100)`,
      [campaign.id, campaign.region, currencyOf(campaign.region)],
    );
    const { rows } = await app.query<{ d: string; s: string; r: string }>(
      `SELECT uplift_deposit_minor AS d, uplift_spent_minor AS s, uplift_refunded_minor AS r
         FROM reward.campaign_basket WHERE campaign_id = $1`,
      [campaign.id],
    );
    expect(rows[0]).toEqual({ d: "0", s: "0", r: "0" });
    // The deposit has not arrived: no uplift line either.
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.campaign_basket SET uplift_deposit_minor = 500 WHERE campaign_id = $1`,
          [campaign.id],
        ),
      ),
    ).toBe("23514");
    await app.query(
      `UPDATE reward.campaign_basket SET deposit_paid_at = now(), deposit_rail_ref = 'rou', uplift_deposit_minor = 500
        WHERE campaign_id = $1`,
      [campaign.id],
    );
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.campaign_basket SET uplift_spent_minor = 400, uplift_refunded_minor = 200 WHERE campaign_id = $1`,
          [campaign.id],
        ),
      ),
    ).toBe("23514");
    await app.query(
      `UPDATE reward.campaign_basket SET uplift_spent_minor = 300, uplift_refunded_minor = 200 WHERE campaign_id = $1`,
      [campaign.id],
    );
  });

  it("takes uplift events with no rail ref, and refuses an uplift deposit without one", async () => {
    const insert = (kind: string, ref: string | null, key: string): Promise<unknown> =>
      app.query(
        `INSERT INTO reward.cash_pool_event (campaign_id, region, currency, kind, amount_minor, rail_ref, external_ref)
         VALUES ($1, $2, $3, $4, 100, $5, $6)`,
        [campaign.id, campaign.region, currencyOf(campaign.region), kind, ref, `${key}:${RUN}`],
      );
    expect(await codeOf(insert("uplift", null, "rou-up"))).toBeNull();
    expect(await codeOf(insert("uplift", "ref", "rou-up2"))).toBe("23514");
    expect(await codeOf(insert("uplift_deposit", "ref", "rou-dep"))).toBeNull();
    expect(await codeOf(insert("uplift_deposit", null, "rou-dep2"))).toBe("23514");
    expect(await codeOf(insert("uplift_refund", "ref", "rou-ref"))).toBeNull();
    expect(await codeOf(insert("bonus", "ref", "rou-bad"))).toBe("23514");
  });
});

describe("reward.outlet_settlement", () => {
  const settle = (start: string, extra = ""): Promise<unknown> =>
    app.query(
      `INSERT INTO reward.outlet_settlement (outlet_id, business_id, region, currency, period_start, period_end,
                                              spend_minor, uplift_minor, total_minor ${extra})
       VALUES ($1, $2, 'AU', 'AUD', $3, ($3::timestamptz + interval '7 days'), 1000, 500, 1500)`,
      [outletId, BIZ, start],
    );

  it("keeps one row per outlet per period, and a total that adds up", async () => {
    expect(await codeOf(settle("2026-12-07T00:00:00Z"))).toBeNull();
    expect(await codeOf(settle("2026-12-07T00:00:00Z"))).toBe("23505");
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.outlet_settlement (outlet_id, business_id, region, currency, period_start, period_end,
                                                  spend_minor, uplift_minor, total_minor)
           VALUES ($1, $2, 'AU', 'AUD', '2026-12-14T00:00:00Z', '2026-12-21T00:00:00Z', 1000, 500, 1400)`,
          [outletId, BIZ],
        ),
      ),
    ).toBe("23514");
  });

  it("is paid only with a transfer reference, and an unknown state is refused", async () => {
    expect(
      await codeOf(
        app.query(`UPDATE reward.outlet_settlement SET state = 'paid' WHERE business_id = $1`, [
          BIZ,
        ]),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(`UPDATE reward.outlet_settlement SET state = 'maybe' WHERE business_id = $1`, [
          BIZ,
        ]),
      ),
    ).toBe("23514");
    await app.query(
      `UPDATE reward.outlet_settlement SET state = 'paid', transfer_ref = 'tr_1', paid_at = now() WHERE business_id = $1`,
      [BIZ],
    );
  });

  it("is walled by region", async () => {
    const client = await app.connect();
    try {
      await client.query(`SELECT set_config('yourtal.region', 'ID', false)`);
      const { rows } = await client.query(
        `SELECT 1 FROM reward.outlet_settlement WHERE business_id = $1`,
        [BIZ],
      );
      expect(rows).toHaveLength(0);
    } finally {
      await client.query(`SELECT set_config('yourtal.region', '', false)`);
      client.release();
    }
  });
});

describe("swaps", () => {
  it("lets an offer be countered once, keeps the offered holding locked, and ends the counter lock when closed", async () => {
    const a = user(1);
    const b = user(2);
    const mine = await holdingFor(a, `${a}-h`);
    const theirs = await holdingFor(b, `${b}-h`);
    const offer = await swapOffer(a, b, mine);
    // A second open offer for the same holding is refused, countered or not.
    expect(await codeOf(swapOffer(a, b, mine))).toBe("23505");
    await app.query(`UPDATE reward.trade_offer SET state = 'countered' WHERE id = $1`, [offer]);
    expect(await codeOf(swapOffer(a, b, mine))).toBe("23505");
    await app.query(
      `INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id, counter_title, counter_kind)
       VALUES ($1, 'AU', $2, 'Theirs', 'freebie')`,
      [offer, theirs],
    );
    // One offer carries one counter.
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id, counter_title, counter_kind)
           VALUES ($1, 'AU', $2, 'Theirs', 'freebie')`,
          [offer, theirs],
        ),
      ),
    ).toBe("23505");
    // The same holding cannot back a second open counter.
    const other = await swapOffer(a, b, await holdingFor(a, `${a}-h2`));
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id, counter_title, counter_kind)
           VALUES ($1, 'AU', $2, 'Theirs', 'freebie')`,
          [other, theirs],
        ),
      ),
    ).toBe("23505");
    await app.query(`UPDATE reward.trade_counter SET open = false WHERE offer_id = $1`, [offer]);
    await app.query(
      `INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id, counter_title, counter_kind)
       VALUES ($1, 'AU', $2, 'Theirs', 'freebie')`,
      [other, theirs],
    );
    // A countered offer is still open: it carries no resolved_at.
    expect(
      await codeOf(
        app.query(`UPDATE reward.trade_offer SET resolved_at = now() WHERE id = $1`, [offer]),
      ),
    ).toBe("23514");
  });

  it("refuses a swap of a voucher, a swap with a price, and `countered` on a plain offer", async () => {
    const a = user(3);
    const b = user(4);
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, voucher_id, item_title, expires_at, swap)
           VALUES ('AU', $1, $2, 'voucher', $3, 'V', now() + interval '1 day', true)`,
          [a, b, randomUUID()],
        ),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, holding_id, item_title, currency, price_minor, expires_at, swap)
           VALUES ('AU', $1, $2, 'freebie', $3, 'F', 'AUD', 100, now() + interval '1 day', true)`,
          [a, b, await holdingFor(a, `${a}-h`)],
        ),
      ),
    ).toBe("23514");
    const plain = await app.query<{ id: string }>(
      `INSERT INTO reward.trade_offer (region, from_user, to_user, item_kind, holding_id, item_title, expires_at)
       VALUES ('AU', $1, $2, 'freebie', $3, 'F', now() + interval '1 day') RETURNING id`,
      [a, b, await holdingFor(a, `${a}-h3`)],
    );
    expect(
      await codeOf(
        app.query(`UPDATE reward.trade_offer SET state = 'countered' WHERE id = $1`, [
          plain.rows[0]!.id,
        ]),
      ),
    ).toBe("23514");
  });

  it("drops a counter with the holding it names (erasing the member who countered needs no new code)", async () => {
    const a = user(5);
    const b = user(6);
    const offer = await swapOffer(a, b, await holdingFor(a, `${a}-h`));
    const theirs = await holdingFor(b, `${b}-h`);
    await app.query(
      `INSERT INTO reward.trade_counter (offer_id, region, counter_holding_id, counter_title, counter_kind)
       VALUES ($1, 'AU', $2, 'Theirs', 'freebie')`,
      [offer, theirs],
    );
    await owner.query(`DELETE FROM reward.holding WHERE id = $1`, [theirs]);
    const { rows } = await owner.query(`SELECT 1 FROM reward.trade_counter WHERE offer_id = $1`, [
      offer,
    ]);
    expect(rows).toHaveLength(0);
  });
});
