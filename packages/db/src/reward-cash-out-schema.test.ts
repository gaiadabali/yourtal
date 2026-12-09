import { afterAll, beforeAll, describe, expect, it } from "vitest";
import pg from "pg";
import { APP_URL, OWNER_URL } from "./database-urls";

/**
 * WP1-T1, migration 20261210090000: the member payout account, one payout per
 * cash-out request, versioned wallet-terms acceptance, and the DSAR erase that
 * now reaches all three, against real Postgres as the app.
 */
const { Pool } = pg;
const RUN = Date.now().toString(36);
const user = (n: number): string => `rco-${RUN}-${String(n)}`;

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

async function cashOutRequest(userId: string): Promise<string> {
  const { rows } = await app.query<{ id: string }>(
    `INSERT INTO reward.cash_request (user_id, region, currency, direction, amount_minor, identity_check, settles_at)
     VALUES ($1, 'AU', 'AUD', 'cash_out', 1000, 'passed', now()) RETURNING id`,
    [userId],
  );
  return rows[0]!.id;
}

beforeAll(() => {
  app = new Pool({ connectionString: APP_URL, max: 4 });
  owner = new Pool({ connectionString: OWNER_URL, max: 2 });
});

afterAll(async () => {
  await owner.query(`DELETE FROM reward.cash_payout WHERE user_id LIKE $1`, [`rco-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.cash_request WHERE user_id LIKE $1`, [`rco-${RUN}-%`]);
  await owner.query(`DELETE FROM reward.member_payout_account WHERE user_id LIKE $1`, [
    `rco-${RUN}-%`,
  ]);
  await owner.query(`DELETE FROM reward.terms_acceptance WHERE user_id LIKE $1`, [`rco-${RUN}-%`]);
  await app.end();
  await owner.end();
});

describe("the member payout account", () => {
  it("is Australian, one per member, with a four-digit last4", async () => {
    const insert = (userId: string, region: string, ref: string, last4: string | null) =>
      app.query(
        `INSERT INTO reward.member_payout_account (user_id, region, provider, account_ref, bank_last4)
         VALUES ($1, $2, 'simulated', $3, $4)`,
        [userId, region, ref, last4],
      );
    await insert(user(1), "AU", `acct-${RUN}-1`, "3456");
    expect(await codeOf(insert(user(1), "AU", `acct-${RUN}-2`, null))).toBe("23505");
    expect(await codeOf(insert(user(2), "AU", `acct-${RUN}-1`, null))).toBe("23505");
    expect(await codeOf(insert(user(3), "ID", `acct-${RUN}-3`, null))).toBe("23514");
    expect(await codeOf(insert(user(4), "AU", `acct-${RUN}-4`, "12a4"))).toBe("23514");
  });
});

describe("the cash payout", () => {
  it("is one row per request, with a unique payout and a failure code only when failed", async () => {
    const requestId = await cashOutRequest(user(5));
    const insert = (request: string, payoutRef: string | null) =>
      app.query(
        `INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref, payout_ref)
         VALUES ($1, $2, 'AU', 'acct', $3)`,
        [request, user(5), payoutRef],
      );
    await insert(requestId, `po-${RUN}-1`);
    expect(await codeOf(insert(requestId, null))).toBe("23505");
    const other = await cashOutRequest(user(5));
    expect(await codeOf(insert(other, `po-${RUN}-1`))).toBe("23505");
    expect(
      await codeOf(
        app.query(`UPDATE reward.cash_payout SET status = 'failed' WHERE request_id = $1`, [
          requestId,
        ]),
      ),
    ).toBe("23514");
    expect(
      await codeOf(
        app.query(`UPDATE reward.cash_payout SET status = 'sent' WHERE request_id = $1`, [
          requestId,
        ]),
      ),
    ).toBe("23514");
    expect(await codeOf(app.query(`DELETE FROM reward.cash_payout`))).toBe("42501");
  });
});

describe("wallet terms acceptance", () => {
  it("is kept per feature and version, insert-only", async () => {
    const accept = (feature: string, version: string) =>
      app.query(
        `INSERT INTO reward.terms_acceptance (user_id, region, feature, version) VALUES ($1, 'AU', $2, $3)`,
        [user(6), feature, version],
      );
    await accept("cash_out", "2026-12-v1");
    await accept("cash_out", "2026-12-v2");
    expect(await codeOf(accept("cash_out", "2026-12-v1"))).toBe("23505");
    expect(await codeOf(accept("swaps", "2026-12-v1"))).toBe("23514");
    expect(
      await codeOf(app.query(`UPDATE reward.terms_acceptance SET version = 'x' WHERE false`)),
    ).toBe("42501");
  });
});

describe("DSAR erase", () => {
  it("removes the subject's rows from all three tables and leaves a bystander alone", async () => {
    const subject = user(7);
    const bystander = user(8);
    for (const who of [subject, bystander]) {
      await app.query(
        `INSERT INTO reward.member_payout_account (user_id, region, provider, account_ref)
         VALUES ($1, 'AU', 'simulated', $2)`,
        [who, `acct-${who}`],
      );
      const requestId = await cashOutRequest(who);
      await app.query(
        `INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref) VALUES ($1, $2, 'AU', $3)`,
        [requestId, who, `acct-${who}`],
      );
      await app.query(
        `INSERT INTO reward.terms_acceptance (user_id, region, feature, version) VALUES ($1, 'AU', 'trading', 'v1')`,
        [who],
      );
    }
    const erased = await app.query<{ n: number }>(`SELECT platform.erase_reward_subject($1) AS n`, [
      subject,
    ]);
    expect(erased.rows[0]?.n).toBeGreaterThanOrEqual(4);
    for (const table of [
      "member_payout_account",
      "cash_payout",
      "terms_acceptance",
      "cash_request",
    ]) {
      const left = await owner.query<{ user_id: string }>(
        `SELECT user_id FROM reward.${table} WHERE user_id IN ($1, $2)`,
        [subject, bystander],
      );
      expect(
        left.rows.map((r) => r.user_id),
        table,
      ).toEqual([bystander]);
    }
  });
});
