import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { err } from "neverthrow";
import { ZodValidationPipe } from "nestjs-zod";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import {
  staffOutletSettlementListSchema,
  staffOutletSettlementSchema,
  studioOutletSettlementsSchema,
} from "@yourtal/contracts/reward/outlet-settlement";
import { AppModule } from "../../../app.module";
import {
  PAYMENT_PROVIDERS,
  type RegionPaymentProviders,
} from "../../../shared/drivers/payment-providers.module";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { seedBusinessMembership } from "../../../shared/testing/seed-business-membership";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { grantStaffRole, ownerPool } from "../../staff/staff.test-helper";
import { PARTNER_OUTLETS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { OutletSettlementService, weekStartUtc } from "./outlet-settlements";

/**
 * WP2-T5 over real sessions, Postgres and Cerbos: a week's captured spends close into one
 * settlement (repeating or racing the job adds nothing), finance approves, the transfer goes
 * through the payout driver once, a business without an account is told so, a failure is retried
 * after `account.updated`, and each business sees only its own.
 */
let app: NestFastifyApplication;
let owner: Pool;
let finance: TestSession;
let outsider: TestSession;
let bizOwner: TestSession;
let bizId: string;
let rival: TestSession;
let service: OutletSettlementService;
let providers: RegionPaymentProviders;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const key = () => ({ "idempotency-key": `test-${randomUUID()}` });
const DAY = 86_400_000;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    .overrideProvider(PARTNER_OUTLETS)
    .useValue(true)
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = ownerPool();
  service = app.get(OutletSettlementService, { strict: false });
  providers = app.get<RegionPaymentProviders>(PAYMENT_PROVIDERS, { strict: false });
  finance = await sessionFor(app, { jurisdiction: "AU" });
  await grantStaffRole(owner, finance.userId, "finance");
  outsider = await sessionFor(app, { jurisdiction: "AU" });
  bizOwner = await sessionFor(app, { jurisdiction: "AU" });
  bizId = await seedBusinessMembership(db, { userId: bizOwner.userId, role: "owner" });
  rival = await sessionFor(app, { jurisdiction: "AU" });
  await seedBusinessMembership(db, { userId: rival.userId, role: "owner" });
});

afterAll(async () => {
  await owner.end();
  await app.close();
});

async function newOutlet(businessId: string): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency)
     VALUES ('AU', $1, $2, '3000', 5000, 'AUD') RETURNING id`,
    [businessId, `Outlet ${randomUUID().slice(0, 8)}`],
  );
  return rows[0]!.id;
}

async function capturedSpend(
  outletId: string,
  cash: number,
  uplift: number,
  at: Date,
): Promise<string> {
  const { rows } = await owner.query<{ id: string }>(
    `INSERT INTO reward.outlet_spend (outlet_id, user_id, region, currency, cash_minor, uplift_minor, code_hash,
                                      state, expires_at, captured_at)
     VALUES ($1, $2, 'AU', 'AUD', $3, $4, $5, 'captured', $6, $6) RETURNING id`,
    [outletId, `ols-${randomUUID()}`, cash, uplift, randomUUID(), at],
  );
  return rows[0]!.id;
}

/** A moment in a week that ended long ago. */
const pastWeek = (weeksAgo: number, plusHours = 5): Date =>
  new Date(weekStartUtc(new Date()).getTime() - weeksAgo * 7 * DAY + plusHours * 3_600_000);

const settlementsOf = async (outletId: string): Promise<Record<string, unknown>[]> =>
  (
    await owner.query<Record<string, unknown>>(
      `SELECT * FROM reward.outlet_settlement WHERE outlet_id = $1 ORDER BY period_start`,
      [outletId],
    )
  ).rows;

async function businessAccount(businessId: string): Promise<string> {
  const created = await providers.AU.payoutAccounts.createAccount({
    idempotencyKey: `connected-account:business:${businessId}`,
    reference: `business:${businessId}`,
    kind: "business",
    payoutSchedule: "manual",
  });
  if (created.isErr()) throw new Error("no account");
  await owner.query(
    `INSERT INTO payment.connected_account (owner_kind, owner_id, region, provider, account_ref)
     VALUES ('business', $1, 'AU', $2, $3) ON CONFLICT DO NOTHING`,
    [businessId, providers.AU.payoutAccounts.provider, created.value.accountRef],
  );
  return created.value.accountRef;
}

describe("closing a week", () => {
  it("folds a finished week's captured spends into one settlement, once", async () => {
    const outletId = await newOutlet(bizId);
    const a = await capturedSpend(outletId, 1_000, 500, pastWeek(2));
    const b = await capturedSpend(outletId, 2_000, 0, pastWeek(2, 40));
    const other = await capturedSpend(outletId, 300, 300, pastWeek(3));
    const thisWeek = await capturedSpend(outletId, 700, 700, new Date());
    expect(await service.closeDue()).toBeGreaterThanOrEqual(2);
    const rows = await settlementsOf(outletId);
    expect(rows).toHaveLength(2);
    expect(
      rows.map((r) => [
        Number(r.spend_minor),
        Number(r.uplift_minor),
        Number(r.total_minor),
        r.state,
      ]),
    ).toEqual([
      [300, 300, 600, "open"],
      [3_000, 500, 3_500, "open"],
    ]);
    const linked = await owner.query<{ id: string; settlement_id: string | null }>(
      `SELECT id, settlement_id FROM reward.outlet_spend WHERE id = ANY($1::uuid[])`,
      [[a, b, other, thisWeek]],
    );
    const byId = Object.fromEntries(linked.rows.map((r) => [r.id, r.settlement_id]));
    expect(byId[a]).toBe(byId[b]);
    expect(byId[a]).not.toBeNull();
    expect(byId[other]).not.toBeNull();
    expect(byId[thisWeek]).toBeNull();
    // Running the job again, or twice at once, adds nothing.
    await Promise.all([service.closeDue(), service.closeDue()]);
    expect(await settlementsOf(outletId)).toHaveLength(2);
  });
});

describe("approval and the transfer", () => {
  it("tells a business with no payout account, then pays once after account.updated", async () => {
    const biz = await seedBusinessMembership(db, {
      userId: (await sessionFor(app, { jurisdiction: "AU" })).userId,
      role: "owner",
    });
    const outletId = await newOutlet(biz);
    await capturedSpend(outletId, 1_500, 500, pastWeek(2));
    await service.closeDue();
    const row = (await settlementsOf(outletId))[0]!;
    const id = row.id as string;

    const approve = await app.inject({
      method: "POST",
      url: `/api/staff/outlet-settlements/${id}/approve`,
      headers: { cookie: finance.cookie, ...key() },
    });
    expect(approve.statusCode).toBe(200);
    expect(staffOutletSettlementSchema.parse(approve.json())).toMatchObject({
      state: "account_needed",
      totalMinor: 2_000,
      businessId: biz,
    });

    const accountRef = await businessAccount(biz);
    await service.retryForAccount(accountRef);
    const paid = (await settlementsOf(outletId))[0]!;
    expect(paid.state).toBe("paid");
    expect(paid.transfer_ref).toMatch(/^simtr_/);
    const ref = paid.transfer_ref;
    // Approving again, or retrying, moves nothing more.
    const again = await app.inject({
      method: "POST",
      url: `/api/staff/outlet-settlements/${id}/approve`,
      headers: { cookie: finance.cookie, ...key() },
    });
    expect(again.json()).toMatchObject({ state: "paid", transferRef: ref });
    await service.retryForAccount(accountRef);
    await service.sweep();
    expect((await settlementsOf(outletId))[0]!.transfer_ref).toBe(ref);
  });

  it("marks a declined transfer failed, and retries it when the account updates", async () => {
    const biz = await seedBusinessMembership(db, {
      userId: (await sessionFor(app, { jurisdiction: "AU" })).userId,
      role: "owner",
    });
    const accountRef = await businessAccount(biz);
    const outletId = await newOutlet(biz);
    await capturedSpend(outletId, 900, 100, pastWeek(2));
    await service.closeDue();
    const row = (await settlementsOf(outletId))[0]!;
    const driver = providers.AU.payoutAccounts;
    const spy = vi
      .spyOn(driver, "transfer")
      .mockResolvedValueOnce(
        err({
          kind: "declined",
          boundary: "disbursement",
          detail: "Account closed.",
          mayHaveSucceeded: false,
        }),
      );
    try {
      const failed = await app.inject({
        method: "POST",
        url: `/api/staff/outlet-settlements/${row.id as string}/approve`,
        headers: { cookie: finance.cookie, ...key() },
      });
      expect(failed.json()).toMatchObject({ state: "failed", failureReason: "Account closed." });
      await service.retryForAccount(accountRef);
      expect((await settlementsOf(outletId))[0]!.state).toBe("paid");
    } finally {
      spy.mockRestore();
    }
  });

  it("keeps a transfer whose answer was lost approved, for the next sweep", async () => {
    const biz = await seedBusinessMembership(db, {
      userId: (await sessionFor(app, { jurisdiction: "AU" })).userId,
      role: "owner",
    });
    await businessAccount(biz);
    const outletId = await newOutlet(biz);
    await capturedSpend(outletId, 900, 100, pastWeek(2));
    await service.closeDue();
    const row = (await settlementsOf(outletId))[0]!;
    const spy = vi
      .spyOn(providers.AU.payoutAccounts, "transfer")
      .mockResolvedValueOnce(
        err({
          kind: "timeout",
          boundary: "disbursement",
          detail: "No answer.",
          mayHaveSucceeded: true,
        }),
      );
    try {
      await service.approve(row.id as string, "finance-test");
      expect((await settlementsOf(outletId))[0]!.state).toBe("approved");
      await service.sweep();
      expect((await settlementsOf(outletId))[0]!.state).toBe("paid");
    } finally {
      spy.mockRestore();
    }
  });
});

describe("who sees what", () => {
  it("shows a business only its own settlements, and Studio the account-needed flag", async () => {
    const outletId = await newOutlet(bizId);
    await capturedSpend(outletId, 800, 200, pastWeek(4));
    await service.closeDue();
    const mine = await app.inject({
      method: "GET",
      url: `/api/${bizId}/studio/outlet-settlements`,
      headers: { cookie: bizOwner.cookie },
    });
    expect(mine.statusCode).toBe(200);
    const body = studioOutletSettlementsSchema.parse(mine.json());
    expect(body.available).toBe(true);
    expect(body.settlements.map((s) => s.outletId)).toContain(outletId);
    // A rival cannot read another business's settlements through its own tenant id, nor through this one.
    const stranger = await app.inject({
      method: "GET",
      url: `/api/${bizId}/studio/outlet-settlements`,
      headers: { cookie: rival.cookie },
    });
    expect(stranger.statusCode).toBe(403);
  });

  it("gives finance the queue and refuses everyone else", async () => {
    const queue = await app.inject({
      method: "GET",
      url: "/api/staff/outlet-settlements?state=open",
      headers: { cookie: finance.cookie },
    });
    expect(queue.statusCode).toBe(200);
    const list = staffOutletSettlementListSchema.parse(queue.json());
    expect(list.available).toBe(true);
    expect(list.settlements.every((s) => s.state === "open")).toBe(true);
    for (const session of [outsider, bizOwner]) {
      const denied = await app.inject({
        method: "GET",
        url: "/api/staff/outlet-settlements",
        headers: { cookie: session.cookie },
      });
      expect(denied.statusCode).toBe(403);
      const approve = await app.inject({
        method: "POST",
        url: `/api/staff/outlet-settlements/${randomUUID()}/approve`,
        headers: { cookie: session.cookie, ...key() },
      });
      expect(approve.statusCode).toBe(403);
    }
    const missing = await app.inject({
      method: "POST",
      url: `/api/staff/outlet-settlements/${randomUUID()}/approve`,
      headers: { cookie: finance.cookie, ...key() },
    });
    expect(missing.statusCode).toBe(404);
  });
});
