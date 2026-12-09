import { randomUUID } from "node:crypto";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { sql } from "drizzle-orm";
import { ok } from "neverthrow";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  memberPayoutAccountViewSchema,
  walletCashDetailSchema,
} from "@yourtal/contracts/reward/wallet-cash";
import type { PayoutAccountsDriver } from "@yourtal/drivers/payout-accounts";
import { AppModule } from "../../../app.module";
import type { RegionPaymentProviders } from "../../../shared/drivers/payment-providers.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor } from "../../../shared/testing/session-for";
import { PaymentEventHandlers } from "../../payments/payment-event-handlers";
import { REWARD_CASH_SETTINGS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { writeCashEntry } from "./cash-book";
import { CashPayoutRunner } from "./cash-payout-runner";
import { WalletCashService } from "./wallet-cash.service";

/**
 * WP1-T5/T6 over HTTP and Postgres on the payout rail, with the simulated payout-accounts
 * driver (onboarded at once, pays at once). The paysim journey, with webhooks and a failing
 * bank, is cash-out-paysim.e2e.test.ts.
 */
let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    .overrideProvider(REWARD_CASH_SETTINGS)
    .useValue({ topUpEnabled: false, cashOutRail: "payout" })
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

/** Earned demo cash, available now. */
async function fund(userId: string, region: "AU" | "ID", amountMinor: number) {
  await writeCashEntry(db, {
    userId,
    region,
    currency: region === "AU" ? "AUD" : "IDR",
    amountMinor,
    kind: "earn",
    externalRef: `test-earn:${randomUUID()}`,
  });
}

function cashOut(cookie: string, amountMinor: number) {
  return app.inject({
    method: "POST",
    url: "/api/wallet/cash/requests",
    headers: { cookie, "idempotency-key": `test-${randomUUID()}` },
    payload: { direction: "cash_out", amountMinor },
  });
}

async function detail(cookie: string) {
  const response = await app.inject({
    method: "GET",
    url: "/api/wallet/cash",
    headers: { cookie },
  });
  expect(response.statusCode).toBe(200);
  return walletCashDetailSchema.parse(response.json());
}

async function linkAccount(cookie: string) {
  const link = await app.inject({
    method: "POST",
    url: "/api/wallet/cash/payout-account/link",
    headers: { cookie },
  });
  expect(link.statusCode).toBe(200);
  return link.json<{ url: string }>().url;
}

describe("member payout account (WP1-T5)", () => {
  it("starts with none, and the simulated provider is ready once linked", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const before = await app.inject({
      method: "GET",
      url: "/api/wallet/cash/payout-account",
      headers: { cookie: member.cookie },
    });
    expect(before.statusCode).toBe(200);
    expect(memberPayoutAccountViewSchema.parse(before.json())).toEqual({
      state: "none",
      bankLast4: null,
    });

    const url = await linkAccount(member.cookie);
    expect(url).toMatch(/\/wallet\/cash\?payouts=returned$/);
    // A second link reuses the same account (keyed on the member).
    await linkAccount(member.cookie);
    const rows = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.member_payout_account WHERE user_id = ${member.userId}`,
    );
    expect(rows.rows[0]?.n).toBe("1");

    const after = await app.inject({
      method: "GET",
      url: "/api/wallet/cash/payout-account",
      headers: { cookie: member.cookie },
    });
    expect(after.json()).toEqual({ state: "ready", bankLast4: "3456" });
  });

  it("is Australia only", async () => {
    const member = await sessionFor(app, { jurisdiction: "ID" });
    const view = await app.inject({
      method: "GET",
      url: "/api/wallet/cash/payout-account",
      headers: { cookie: member.cookie },
    });
    expect(view.statusCode).toBe(409);
    expect(view.json()).toMatchObject({ code: "not_in_region" });
  });

  it("is the owner's alone: signed out is refused", async () => {
    const view = await app.inject({ method: "GET", url: "/api/wallet/cash/payout-account" });
    expect(view.statusCode).toBe(401);
  });
});

describe("cash-out on the payout rail (WP1-T6)", () => {
  it("needs a ready payout account first", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    await fund(member.userId, "AU", 2_000);
    const refused = await cashOut(member.cookie, 1_000);
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "payout_account_needed" });
    expect((await detail(member.cookie)).availableMinor).toBe(2_000);
  });

  it("debits, queues a payout in the same step, and the sweep (not settleDue) pays it", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    await fund(member.userId, "AU", 2_000);
    await linkAccount(member.cookie);

    const out = await cashOut(member.cookie, 1_000);
    expect(out.statusCode).toBe(201);
    const requestId = out.json<{ requestId: string }>().requestId;
    expect(out.json()).toMatchObject({
      state: "pending",
      payout: { status: "transfer_pending", bankLast4: "3456" },
    });
    expect((await detail(member.cookie)).availableMinor).toBe(1_000);

    // The book rail's settleDue never touches a payout-rail request, however late it is.
    const later = new Date(Date.now() + 365 * 24 * 60 * 60_000);
    expect(await app.get(WalletCashService).settleDue(member.userId, later)).toBe(0);
    const still = await db.execute<{ state: string; rail: string }>(
      sql`SELECT state, rail FROM reward.cash_request WHERE id = ${requestId}`,
    );
    expect(still.rows[0]).toEqual({ state: "pending", rail: "cash-sim" });

    expect(await app.get(CashPayoutRunner).sweep()).toBeGreaterThanOrEqual(1);
    const after = await detail(member.cookie);
    expect(after.requests[0]).toMatchObject({
      requestId,
      state: "paid",
      payout: { status: "paid", bankLast4: "3456" },
    });
    expect(after.availableMinor).toBe(1_000);
  });

  it("keeps an Indonesian cash-out on the book rail", async () => {
    const member = await sessionFor(app, { jurisdiction: "ID" });
    await fund(member.userId, "ID", 200_000);
    const out = await cashOut(member.cookie, 100_000);
    expect(out.statusCode).toBe(201);
    expect(out.json()).toMatchObject({ state: "pending", payout: null });
  });

  it("never calls the driver twice for one row when two sweeps race", async () => {
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const requestId = randomUUID();
    await db.execute(sql`
      INSERT INTO reward.cash_request (id, user_id, region, currency, direction, amount_minor, identity_check, settles_at)
      VALUES (${requestId}, ${member.userId}, 'AU', 'AUD', 'cash_out', 1000, 'passed', now())`);
    await db.execute(sql`
      INSERT INTO reward.cash_payout (request_id, user_id, region, account_ref)
      VALUES (${requestId}, ${member.userId}, 'AU', ${`acct_race_${requestId}`})`);

    const calls: string[] = [];
    const slow: Partial<PayoutAccountsDriver> = {
      async transfer(request) {
        calls.push(`transfer:${request.reference}`);
        await new Promise((resolve) => setTimeout(resolve, 300));
        return ok({ transferRef: `tr_${request.idempotencyKey}` });
      },
      payout(request) {
        calls.push(`payout:${request.reference}`);
        return Promise.resolve(
          ok({ payoutRef: `po_${request.idempotencyKey}`, status: "pending" as const }),
        );
      },
    };
    const providers = { AU: { payoutAccounts: slow } } as unknown as RegionPaymentProviders;
    const settings = { topUpEnabled: false, cashOutRail: "payout" as const };
    const runner = () =>
      new CashPayoutRunner(providers, db, settings, true, new PaymentEventHandlers());
    await Promise.all([runner().sweep(), runner().sweep()]);

    const mine = calls.filter((call) => call.endsWith(`cash-out:${requestId}`));
    expect(mine).toEqual([`transfer:cash-out:${requestId}`, `payout:cash-out:${requestId}`]);
    const row = await db.execute<{ status: string }>(
      sql`SELECT status FROM reward.cash_payout WHERE request_id = ${requestId}`,
    );
    expect(row.rows[0]?.status).toBe("payout_pending");
  });
});
