import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * docs/16 X, migration 20261205100000_reward_basket_wallet.sql: the basket's
 * money rules, the append-only simulated cash ledger, the region wall and the
 * DSAR erase, against real Postgres as the app role. Borrows one seeded
 * campaign for the basket's foreign key and removes its basket afterwards.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `rwd-${RUN}-${String(n)}`;

let app: pg.Pool;
let owner: pg.Pool;
let campaign: { id: string; region: "AU" | "ID" };

async function codeOf(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "no-code";
  }
}

const currencyOf = (region: "AU" | "ID"): string => (region === "AU" ? "AUD" : "IDR");

beforeAll(async () => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
  const { rows } = await owner.query<{ id: string; region: "AU" | "ID" }>(
    `SELECT id, region FROM campaign.campaigns
      WHERE id NOT IN (SELECT campaign_id FROM reward.campaign_basket) LIMIT 1`,
  );
  campaign = rows[0]!;
});

afterAll(async () => {
  await owner.query(`DELETE FROM reward.campaign_basket WHERE campaign_id = $1`, [campaign.id]);
  await owner.query(`DELETE FROM reward.holding WHERE user_id LIKE $1`, [`rwd-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.cash_sim_entry WHERE user_id LIKE $1`, [`rwd-${RUN}-%`]);
  await app.end();
  await owner.end();
});

describe("reward.campaign_basket", () => {
  it("refuses paying out more than the deposit, and cash in the other region's currency", async () => {
    const other = campaign.region === "AU" ? "IDR" : "AUD";
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.campaign_basket (campaign_id, region, cash_currency, cash_deposit_minor, cash_per_viewer_minor)
           VALUES ($1, $2, $3, 1000, 100)`,
          [campaign.id, campaign.region, other],
        ),
      ),
    ).toBe("23514");
    await app.query(
      `INSERT INTO reward.campaign_basket (campaign_id, region, cash_currency, cash_deposit_minor, cash_per_viewer_minor)
       VALUES ($1, $2, $3, 1000, 100)`,
      [campaign.id, campaign.region, currencyOf(campaign.region)],
    );
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.campaign_basket SET cash_paid_minor = 900, cash_refunded_minor = 200 WHERE campaign_id = $1`,
          [campaign.id],
        ),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.campaign_basket SET cash_simulated = false WHERE campaign_id = $1`,
          [campaign.id],
        ),
      ),
    ).toBe("23514");
  });

  it("ties listings to voucher lines and holds a line to its cap", async () => {
    const insert = (kind: string, listing: string | null, issued = 0) =>
      app.query(
        `INSERT INTO reward.basket_line (campaign_id, line_no, region, kind, title, units_per_viewer, max_units, issued_units, listing_id)
         VALUES ($1, $2, $3, $4, 'Line', 1, 5, $5, $6)`,
        [campaign.id, Math.floor(Math.random() * 19) + 1, campaign.region, kind, issued, listing],
      );
    expect(await codeOf(insert("voucher", null))).toBe("23514");
    expect(await codeOf(insert("freebie", randomUUID()))).toBe("23514");
    expect(await codeOf(insert("freebie", null, 6))).toBe("23514");
    expect(await codeOf(insert("points", null))).toBe("23514");
  });
});

describe("reward.cash_sim_entry", () => {
  it("is insert-only for the app and keeps sign and kind together", async () => {
    const region = campaign.region;
    await app.query(
      `INSERT INTO reward.cash_sim_entry (user_id, region, currency, amount_minor, kind, external_ref)
       VALUES ($1, $2, $3, 250, 'earn', $4)`,
      [user(1), region, currencyOf(region), `t-${RUN}-1`],
    );
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.cash_sim_entry (user_id, region, currency, amount_minor, kind, external_ref)
           VALUES ($1, $2, $3, -250, 'earn', $4)`,
          [user(1), region, currencyOf(region), `t-${RUN}-2`],
        ),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(`UPDATE reward.cash_sim_entry SET amount_minor = 1 WHERE user_id = $1`, [
          user(1),
        ]),
      ),
    ).toBe("42501");
    expect(
      await codeOf(app.query(`DELETE FROM reward.cash_sim_entry WHERE user_id = $1`, [user(1)])),
    ).toBe("42501");
  });
});

describe("region wall and erasure", () => {
  it("hides the other region's holdings and erases a subject through the function", async () => {
    await app.query(
      `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref)
       VALUES ($1, 'AU', 'freebie', 'biz', 'Free coffee', 1, $2)`,
      [user(2), `h-${RUN}-1`],
    );
    const client = await app.connect();
    try {
      await client.query(`SELECT set_config('yourtal.region', 'ID', false)`);
      const walled = await client.query(`SELECT 1 FROM reward.holding WHERE user_id = $1`, [
        user(2),
      ]);
      expect(walled.rowCount).toBe(0);
      await client.query(`SELECT set_config('yourtal.region', '', false)`);
    } finally {
      client.release();
    }
    const erased = await app.query<{ n: number }>(`SELECT platform.erase_reward_subject($1) AS n`, [
      user(2),
    ]);
    expect(erased.rows[0]?.n).toBe(1);
    await expect(app.query(`SELECT platform.erase_reward_subject('')`)).rejects.toThrow(/subject/);
  });
});
