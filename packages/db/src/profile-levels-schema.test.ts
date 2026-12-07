import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * Migrations 20261207130000_profile_levels.sql and
 * 20261207140000_participation_channels.sql, against real Postgres as the
 * app role: codes only, the region wall, the seeded uplift settings, code
 * hashes, one redemption per member per code, and the DSAR erase.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `lvl-${RUN}-${String(n)}`;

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

const hash = (n: number): string =>
  createHash("sha256")
    .update(`${RUN}-${String(n)}`)
    .digest("hex");

beforeAll(async () => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
  const { rows } = await owner.query<{ id: string; region: "AU" | "ID" }>(
    `SELECT id, region FROM campaign.campaigns LIMIT 1`,
  );
  campaign = rows[0]!;
});

afterAll(async () => {
  await owner.query(`DELETE FROM campaign.participation_redemption WHERE user_id LIKE $1`, [
    `lvl-${RUN}-%`,
  ]);
  await owner.query(
    `DELETE FROM campaign.participation_code WHERE batch_id IN
       (SELECT id FROM campaign.participation_code_batch WHERE created_by = $1)`,
    [`lvl-${RUN}`],
  );
  await owner.query(`DELETE FROM campaign.participation_code_batch WHERE created_by = $1`, [
    `lvl-${RUN}`,
  ]);
  await owner.query(`DELETE FROM identity.profile_attribute WHERE user_id LIKE $1`, [
    `lvl-${RUN}-%`,
  ]);
  await owner.query(`DELETE FROM identity.profile_intake WHERE user_id LIKE $1`, [`lvl-${RUN}-%`]);
  await app.end();
  await owner.end();
});

describe("identity.profile_attribute", () => {
  it("stores category codes only, from a known source and kind", async () => {
    const insert = (source: string, kind: string, code: string) =>
      app.query(
        `INSERT INTO identity.profile_attribute (user_id, region, source, kind, code)
         VALUES ($1, 'AU', $2, $3, $4)`,
        [user(1), source, kind, code],
      );
    expect(await codeOf(insert("ftr", "occupation", "professionals"))).toBeNull();
    expect(await codeOf(insert("ftr", "occupation", "Dr Smith's clinic"))).toBe("23514");
    expect(await codeOf(insert("mailbox", "inbox_interest", "sport"))).toBe("23514");
    expect(await codeOf(insert("snapapps", "amount", "groceries"))).toBe("23514");
  });

  it("keeps the region wall", async () => {
    const client = await app.connect();
    try {
      await client.query(`SELECT set_config('yourtal.region', 'ID', false)`);
      const { rows } = await client.query(
        `SELECT 1 FROM identity.profile_attribute WHERE user_id = $1`,
        [user(1)],
      );
      expect(rows).toHaveLength(0);
      expect(
        await codeOf(
          client.query(
            `INSERT INTO identity.profile_attribute (user_id, region, source, kind, code)
             VALUES ($1, 'AU', 'self', 'occupation', 'sales')`,
            [user(2)],
          ),
        ),
      ).toBe("42501");
    } finally {
      await client.query(`SELECT set_config('yourtal.region', '', false)`);
      client.release();
    }
  });

  it("answers a repeated partner push from the intake log", async () => {
    const intake = () =>
      app.query(
        `INSERT INTO identity.profile_intake (partner_id, intake_ref, user_id, region, outcome, code_count)
         VALUES ('ftr', $1, $2, 'AU', 'stored', 1)`,
        [`ref-${RUN}`, user(1)],
      );
    expect(await codeOf(intake())).toBeNull();
    expect(await codeOf(intake())).toBe("23505");
  });

  it("seeds the owner's uplifts in both regions, and maps the three partners", async () => {
    const { rows } = await app.query<{ region: string; value: { upliftBps: object } }>(
      `SELECT region, value FROM platform.region_setting WHERE key = 'profile_levels' ORDER BY region`,
    );
    expect(rows.map((row) => row.region)).toEqual(["AU", "ID"]);
    for (const row of rows) {
      expect(row.value.upliftBps).toEqual({ "2": 1000, "3": 2000, "4": 3000 });
    }
    const sources = await app.query<{ partner_id: string; source: string }>(
      `SELECT partner_id, source FROM platform.partner_profile_source ORDER BY source`,
    );
    expect(sources.rows).toEqual([
      { partner_id: "ftr", source: "ftr" },
      { partner_id: "snap-app", source: "snapapps" },
      { partner_id: "spambank", source: "spambank" },
    ]);
  });
});

describe("campaign.participation_*", () => {
  it("allows one redemption per member per code, and keeps hashes well formed", async () => {
    const batch = await app.query<{ id: string }>(
      `INSERT INTO campaign.participation_code_batch (campaign_id, region, channel, kind, code_count, created_by)
       VALUES ($1, $2, 'print_code', 'per_member', 1, $3) RETURNING id`,
      [campaign.id, campaign.region, `lvl-${RUN}`],
    );
    const batchId = batch.rows[0]!.id;
    expect(
      await codeOf(
        app.query(
          `INSERT INTO campaign.participation_code (batch_id, campaign_id, region, code_hash)
           VALUES ($1, $2, $3, 'not-a-hash')`,
          [batchId, campaign.id, campaign.region],
        ),
      ),
    ).toBe("23514");
    const code = await app.query<{ id: string }>(
      `INSERT INTO campaign.participation_code (batch_id, campaign_id, region, code_hash, plain_code)
       VALUES ($1, $2, $3, $4, 'ABCDE23456') RETURNING id`,
      [batchId, campaign.id, campaign.region, hash(1)],
    );
    const redeem = (who: string) =>
      app.query(
        `INSERT INTO campaign.participation_redemption (id, code_id, campaign_id, user_id, region, channel, state)
         VALUES ($1, $2, $3, $4, $5, 'print_code', 'verified')`,
        [randomUUID(), code.rows[0]!.id, campaign.id, who, campaign.region],
      );
    expect(await codeOf(redeem(user(3)))).toBeNull();
    expect(await codeOf(redeem(user(3)))).toBe("23505");
    expect(await codeOf(redeem(user(4)))).toBeNull();
  });

  it("erases a subject's profile, intake log and redemptions", async () => {
    const profile = await app.query<{ n: number }>(
      `SELECT platform.erase_profile_subject($1) AS n`,
      [user(1)],
    );
    expect(profile.rows[0]!.n).toBe(2);
    const redemptions = await app.query<{ n: number }>(
      `SELECT platform.erase_participation_subject($1) AS n`,
      [user(3)],
    );
    expect(redemptions.rows[0]!.n).toBe(1);
    const again = await app.query<{ n: number }>(`SELECT platform.erase_profile_subject($1) AS n`, [
      user(1),
    ]);
    expect(again.rows[0]!.n).toBe(0);
  });
});
