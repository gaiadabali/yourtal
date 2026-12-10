import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { staffCashOutListSchema, type StaffCashOutRow } from "@yourtal/contracts/staff/cash-outs";
import { toMinorUnits } from "@yourtal/contracts/money";
import { AppModule } from "../../../app.module";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { grantStaffRole, ownerPool } from "../staff.test-helper";

/** WP1-T8 over real sessions, Postgres and Cerbos: finance reads the queue; every other role gets 403. */
let app: NestFastifyApplication;
let owner: Pool;
let finance: TestSession;
/** Member ids seeded here, so the test reads only its own rows. */
const seeded: Record<string, { requestId: string; userId: string }> = {};

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = ownerPool();
  finance = await sessionFor(app, { jurisdiction: "AU" });
  await grantStaffRole(owner, finance.userId, "finance");

  // A paid payout-rail request with a bank account, a failed one, a book-rail one, and a top-up.
  const paidUser = randomUUID();
  const failedUser = randomUUID();
  const bookUser = randomUUID();
  seeded["paid"] = {
    requestId: await insertRequest(paidUser, "cash_out", "paid", 5000),
    userId: paidUser,
  };
  seeded["failed"] = {
    requestId: await insertRequest(failedUser, "cash_out", "paid", 2500),
    userId: failedUser,
  };
  seeded["book"] = {
    requestId: await insertRequest(bookUser, "cash_out", "pending", 1500),
    userId: bookUser,
  };
  seeded["topUp"] = {
    requestId: await insertRequest(bookUser, "top_up", "paid", 900),
    userId: bookUser,
  };
  await owner.query(
    `INSERT INTO reward.member_payout_account (user_id, region, provider, account_ref, bank_last4)
     VALUES ($1, 'AU', 'simulated', $2, '0456')`,
    [paidUser, `acct_${randomUUID()}`],
  );
  await owner.query(
    `INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref, status)
     VALUES ($1, $2, 'AU', 'acct_x', 'paid')`,
    [seeded["paid"].requestId, paidUser],
  );
  await owner.query(
    `INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref, status, failure_code)
     VALUES ($1, $2, 'AU', 'acct_y', 'failed', 'account_closed')`,
    [seeded["failed"].requestId, failedUser],
  );
});

afterAll(async () => {
  const requestIds = Object.values(seeded).map((row) => row.requestId);
  await owner.query(`DELETE FROM reward.cash_payout WHERE request_id = ANY($1::uuid[])`, [
    requestIds,
  ]);
  await owner.query(`DELETE FROM reward.cash_request WHERE id = ANY($1::uuid[])`, [requestIds]);
  await owner.query(`DELETE FROM reward.member_payout_account WHERE user_id = $1`, [
    seeded["paid"]?.userId,
  ]);
  await owner.end();
  await app.close();
});

async function insertRequest(
  userId: string,
  direction: "cash_out" | "top_up",
  state: "pending" | "paid",
  amountMinor: number,
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO reward.cash_request
       (user_id, region, currency, direction, amount_minor, state, identity_check, settles_at, settled_at)
     VALUES ($1, 'AU', 'AUD', $2, $3, $4, $5, now(), $6)
     RETURNING id`,
    [
      userId,
      direction,
      amountMinor,
      state,
      direction === "cash_out" ? "passed" : "not_needed",
      state === "pending" ? null : new Date(),
    ],
  );
  return rows[0]!.id;
}

function get(cookie: string, query = "") {
  return app.inject({ method: "GET", url: `/api/staff/cash-outs${query}`, headers: { cookie } });
}

describe("GET /api/staff/cash-outs", () => {
  it("lets finance read the queue, with exactly the agreed fields on every row", async () => {
    const response = await get(finance.cookie);
    expect(response.statusCode).toBe(200);
    const rows = staffCashOutListSchema.parse(response.json());
    for (const row of response.json<Record<string, unknown>[]>()) {
      expect(Object.keys(row).sort()).toEqual(
        [
          "accountLast4",
          "amountMinor",
          "currency",
          "failureCode",
          "payoutStatus",
          "requestId",
          "state",
          "userId",
        ].sort(),
      );
    }

    const byId = new Map(rows.map((row) => [row.requestId, row]));
    const expected = (key: string, row: Omit<StaffCashOutRow, "requestId" | "userId">) => ({
      requestId: seeded[key]!.requestId,
      userId: seeded[key]!.userId,
      ...row,
    });
    expect(byId.get(seeded["paid"]!.requestId)).toEqual(
      expected("paid", {
        currency: "AUD",
        amountMinor: toMinorUnits(5000),
        state: "paid",
        payoutStatus: "paid",
        failureCode: null,
        accountLast4: "0456",
      }),
    );
    expect(byId.get(seeded["failed"]!.requestId)).toEqual(
      expected("failed", {
        currency: "AUD",
        amountMinor: toMinorUnits(2500),
        state: "paid",
        payoutStatus: "failed",
        failureCode: "account_closed",
        accountLast4: null,
      }),
    );
    // The book rail has no payout row and no account.
    expect(byId.get(seeded["book"]!.requestId)).toEqual(
      expected("book", {
        currency: "AUD",
        amountMinor: toMinorUnits(1500),
        state: "pending",
        payoutStatus: null,
        failureCode: null,
        accountLast4: null,
      }),
    );
    // Only cash-out requests are listed.
    expect(byId.has(seeded["topUp"]!.requestId)).toBe(false);
  });

  it("lists newest first and is bounded", async () => {
    const rows = staffCashOutListSchema.parse((await get(finance.cookie)).json());
    expect(rows.length).toBeLessThanOrEqual(100);
    const book = rows.findIndex((row) => row.requestId === seeded["book"]!.requestId);
    const paid = rows.findIndex((row) => row.requestId === seeded["paid"]!.requestId);
    expect(book).toBeLessThan(paid);
  });

  it("filters on the request's state and refuses an unknown one", async () => {
    const pending = staffCashOutListSchema.parse(
      (await get(finance.cookie, "?state=pending")).json(),
    );
    expect(pending.length).toBeGreaterThan(0);
    expect(pending.every((row) => row.state === "pending")).toBe(true);
    expect(pending.map((row) => row.requestId)).toContain(seeded["book"]!.requestId);
    expect((await get(finance.cookie, "?state=bogus")).statusCode).toBe(400);
  });

  it("refuses every other staff role and a plain member", async () => {
    for (const role of ["support", "moderator", "risk_analyst", "ops", "admin"] as const) {
      const session = await sessionFor(app, { jurisdiction: "AU" });
      await grantStaffRole(owner, session.userId, role);
      expect((await get(session.cookie)).statusCode, role).toBe(403);
    }
    const member = await sessionFor(app, { jurisdiction: "AU" });
    expect((await get(member.cookie)).statusCode).toBe(403);
  });
});
