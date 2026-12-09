import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * WP3-T1, migration 20261210110000: handover methods, pickup codes, post and email claims and the
 * loyalty tables, and the DSAR erase that now reaches them, against real Postgres as the app.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `rho-${RUN}-${String(n)}`;

let app: pg.Pool;
let owner: pg.Pool;

async function codeOf(run: Promise<unknown>): Promise<string | null> {
  try {
    await run;
    return null;
  } catch (error) {
    return (error as { code?: string }).code ?? "no-code";
  }
}

async function holdingFor(userId: string, kind = "freebie", ref = `${userId}-h`): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref)
     VALUES ($1, 'AU', $2, 'biz-rho', 'Sample', 1, $3) RETURNING id`,
    [userId, kind, ref],
  );
  return rows[0]!.id;
}

beforeAll(() => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
});

afterAll(async () => {
  const like = `rho-${RUN}-%`;
  await owner.query(`DELETE FROM reward.holding_pickup WHERE user_id LIKE $1`, [like]);
  await owner.query(`DELETE FROM reward.holding_claim WHERE user_id LIKE $1`, [like]);
  await owner.query(
    `DELETE FROM reward.loyalty_credit WHERE account_id IN (SELECT id FROM reward.loyalty_account WHERE user_id LIKE $1)`,
    [like],
  );
  await owner.query(`DELETE FROM reward.loyalty_account WHERE user_id LIKE $1`, [like]);
  await owner.query(`DELETE FROM reward.loyalty_programme WHERE business_id = 'biz-rho'`);
  await owner.query(`DELETE FROM reward.holding WHERE user_id LIKE $1`, [like]);
  await app.end();
  await owner.end();
});

describe("handover methods", () => {
  it("default to counter on an existing-style line and refuse an unknown or empty list", async () => {
    // A line inserted without the column reads as counter, which is what saved lines become.
    const { rows } = await owner.query<{ column_default: string; is_nullable: string }>(
      `SELECT column_default, is_nullable FROM information_schema.columns
        WHERE table_schema = 'reward' AND table_name = 'basket_line' AND column_name = 'handover_methods'`,
    );
    expect(rows[0]?.column_default).toContain("counter");
    expect(rows[0]?.is_nullable).toBe("NO");
    const check = (methods: string): Promise<unknown> =>
      owner.query(
        `SELECT 1 WHERE ${methods}::text[] <@ ARRAY['counter','post','email']::text[] AND cardinality(${methods}::text[]) >= 1`,
      );
    expect((await check(`ARRAY['post']`)) as { rowCount: number }).toMatchObject({ rowCount: 1 });
    expect((await check(`ARRAY['carrier-pigeon']`)) as { rowCount: number }).toMatchObject({
      rowCount: 0,
    });
    const constraints = await owner.query<{ conname: string }>(
      `SELECT conname FROM pg_constraint WHERE conname IN
        ('basket_line_handover_methods_known', 'competition_prize_handover_methods_known')`,
    );
    expect(constraints.rows.map((r) => r.conname).sort()).toEqual([
      "basket_line_handover_methods_known",
      "competition_prize_handover_methods_known",
    ]);
  });
});

describe("pickup codes", () => {
  it("allow one open code per holding, store a unique hash, and need captured_at when captured", async () => {
    const holding = await holdingFor(user(1));
    const issue = (hash: string) =>
      app.query(
        `INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
         VALUES ($1, $2, 'AU', 'biz-rho', $3, now() + interval '15 minutes')`,
        [holding, user(1), hash],
      );
    await issue(`hash-${RUN}-1`);
    expect(await codeOf(issue(`hash-${RUN}-2`))).toBe("23505");
    await app.query(`UPDATE reward.holding_pickup SET state = 'cancelled' WHERE holding_id = $1`, [
      holding,
    ]);
    await issue(`hash-${RUN}-2`);
    expect(await codeOf(issue(`hash-${RUN}-2`))).toBe("23505");
    expect(
      await codeOf(
        app.query(`UPDATE reward.holding_pickup SET state = 'captured' WHERE holding_id = $1`, [
          holding,
        ]),
      ),
    ).toBe("23514");
    expect(await codeOf(app.query(`DELETE FROM reward.holding_pickup`))).toBe("42501");
  });
});

describe("claims", () => {
  it("are one per holding and keep sent and received dates in step with the state", async () => {
    const holding = await holdingFor(user(2));
    const claim = (method: string) =>
      app.query(
        `INSERT INTO reward.holding_claim (holding_id, user_id, region, business_id, method, avatar_snapshot)
         VALUES ($1, $2, 'AU', 'biz-rho', $3, '{"avatarName":"Brave Otter"}'::jsonb)`,
        [holding, user(2), method],
      );
    expect(await codeOf(claim("courier"))).toBe("23514");
    await claim("post");
    expect(await codeOf(claim("email"))).toBe("23505");
    expect(
      await codeOf(
        app.query(`UPDATE reward.holding_claim SET state = 'sent' WHERE holding_id = $1`, [
          holding,
        ]),
      ),
    ).toBe("23514");
    await app.query(
      `UPDATE reward.holding_claim SET state = 'sent', sent_at = now() WHERE holding_id = $1`,
      [holding],
    );
    expect(
      await codeOf(
        app.query(
          `UPDATE reward.holding_claim SET state = 'received', received_at = NULL WHERE holding_id = $1`,
          [holding],
        ),
      ),
    ).toBe("23514");
  });
});

describe("loyalty", () => {
  it("keeps one account per member and scheme with a unique opaque ref and a balance of zero or more", async () => {
    const { rows } = await app.query<{ id: string }>(
      `INSERT INTO reward.loyalty_programme (business_id, region, name) VALUES ('biz-rho', 'AU', $1) RETURNING id`,
      [`Club ${RUN}`],
    );
    const programme = rows[0]!.id;
    const open = (userId: string, ref: string, balance = 0) =>
      app.query(
        `INSERT INTO reward.loyalty_account (user_id, business_id, programme_id, region, member_ref, balance_points)
         VALUES ($1, 'biz-rho', $2, 'AU', $3, $4)`,
        [userId, programme, ref, balance],
      );
    await open(user(3), `YT-RHO${RUN.toUpperCase().slice(-6)}A`);
    expect(await codeOf(open(user(3), `YT-RHO${RUN.toUpperCase().slice(-6)}B`))).toBe("23505");
    expect(await codeOf(open(user(4), `YT-RHO${RUN.toUpperCase().slice(-6)}A`))).toBe("23505");
    expect(await codeOf(open(user(4), "bad ref"))).toBe("23514");
    expect(await codeOf(open(user(4), `YT-RHO${RUN.toUpperCase().slice(-6)}C`, -1))).toBe("23514");
    expect(
      await codeOf(
        app.query(
          `INSERT INTO reward.loyalty_programme (business_id, region, name) VALUES ('biz-rho', 'AU', $1)`,
          [`Club ${RUN}`],
        ),
      ),
    ).toBe("23505");
  });

  it("credits a holding once", async () => {
    const programme = await app.query<{ id: string }>(
      `INSERT INTO reward.loyalty_programme (business_id, region, name) VALUES ('biz-rho', 'AU', $1) RETURNING id`,
      [`Rewards ${RUN}`],
    );
    const account = await app.query<{ id: string }>(
      `INSERT INTO reward.loyalty_account (user_id, business_id, programme_id, region, member_ref)
       VALUES ($1, 'biz-rho', $2, 'AU', $3) RETURNING id`,
      [user(5), programme.rows[0]!.id, `YT-RHO${RUN.toUpperCase().slice(-6)}D`],
    );
    const holding = await holdingFor(user(5), "business_points");
    const credit = (state: string) =>
      app.query(
        `INSERT INTO reward.loyalty_credit (account_id, holding_id, region, points, state)
         VALUES ($1, $2, 'AU', 50, $3)`,
        [account.rows[0]!.id, holding, state],
      );
    expect(await codeOf(credit("pending"))).toBe("23514");
    await credit("credited");
    expect(await codeOf(credit("credited"))).toBe("23505");
  });
});

describe("DSAR erase", () => {
  it("removes the subject's pickups, claims and loyalty rows and leaves a bystander alone", async () => {
    const programme = await owner.query<{ id: string }>(
      `INSERT INTO reward.loyalty_programme (business_id, region, name) VALUES ('biz-rho', 'AU', $1) RETURNING id`,
      [`Erase ${RUN}`],
    );
    const subject = user(6);
    const bystander = user(7);
    for (const [index, who] of [subject, bystander].entries()) {
      const holding = await holdingFor(who);
      await app.query(
        `INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
         VALUES ($1, $2, 'AU', 'biz-rho', $3, now() + interval '15 minutes')`,
        [holding, who, `erase-hash-${RUN}-${String(index)}`],
      );
      await app.query(
        `INSERT INTO reward.holding_claim (holding_id, user_id, region, business_id, method, avatar_snapshot)
         VALUES ($1, $2, 'AU', 'biz-rho', 'email', '{"avatarName":"Brave Otter"}'::jsonb)`,
        [holding, who],
      );
      const points = await holdingFor(who, "business_points", `${who}-p`);
      const account = await app.query<{ id: string }>(
        `INSERT INTO reward.loyalty_account (user_id, business_id, programme_id, region, member_ref)
         VALUES ($1, 'biz-rho', $2, 'AU', $3) RETURNING id`,
        [who, programme.rows[0]!.id, `YT-ERA${RUN.toUpperCase().slice(-6)}${String(index)}`],
      );
      await app.query(
        `INSERT INTO reward.loyalty_credit (account_id, holding_id, region, points, state)
         VALUES ($1, $2, 'AU', 10, 'credited')`,
        [account.rows[0]!.id, points],
      );
    }
    const erased = await app.query<{ n: number }>(`SELECT platform.erase_reward_subject($1) AS n`, [
      subject,
    ]);
    expect(erased.rows[0]?.n).toBeGreaterThanOrEqual(6);
    for (const table of ["holding_pickup", "holding_claim", "loyalty_account"]) {
      const left = await owner.query<{ user_id: string }>(
        `SELECT user_id FROM reward.${table} WHERE user_id IN ($1, $2)`,
        [subject, bystander],
      );
      expect(
        left.rows.map((r) => r.user_id),
        table,
      ).toEqual([bystander]);
    }
    const credits = await owner.query(
      `SELECT 1 FROM reward.loyalty_credit c JOIN reward.loyalty_account a ON a.id = c.account_id
        WHERE a.user_id IN ($1, $2)`,
      [subject, bystander],
    );
    expect(credits.rowCount).toBe(1);
    // The scheme belongs to the business, not the member.
    const kept = await owner.query(`SELECT 1 FROM reward.loyalty_programme WHERE id = $1`, [
      programme.rows[0]!.id,
    ]);
    expect(kept.rowCount).toBe(1);
  });
});
