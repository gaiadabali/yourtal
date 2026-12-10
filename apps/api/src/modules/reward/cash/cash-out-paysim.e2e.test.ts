import { randomUUID } from "node:crypto";
import type { AddressInfo } from "node:net";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { sql } from "drizzle-orm";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { walletCashDetailSchema } from "@yourtal/contracts/reward/wallet-cash";
import { createPaymentProviders } from "@yourtal/drivers/payment-providers";
import { signStripePayload } from "@yourtal/drivers/stripe/signature";
import { createBrowser } from "@yourtal/paysim/browser";
import type { PaySimBrowser } from "@yourtal/paysim/browser";
import { startPaySimServer } from "@yourtal/paysim/server";
import type { PaySimServer } from "@yourtal/paysim/server";
import { AppModule } from "../../../app.module";
import { PAYMENT_PROVIDERS } from "../../../shared/drivers/payment-providers.module";
import type { RegionPaymentProviders } from "../../../shared/drivers/payment-providers.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor } from "../../../shared/testing/session-for";
import { REWARD_CASH_SETTINGS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { writeCashEntry } from "./cash-book";
import { CashPayoutRunner } from "./cash-payout-runner";

/**
 * WP1-T5/T6 end to end with the payment simulation in-process: the Stripe payout-accounts
 * driver pointed at it, the API's webhook route over real HTTP. A member adds bank details
 * on the simulation's page, cashes out AUD $10.00, and is paid after the simulated 30-second
 * payout delay; a bad bank returns the cash exactly once; a replayed webhook and a restart
 * between the transfer and the payout move nothing twice. Copies stripe-payouts.e2e.test.ts.
 */
let app: NestFastifyApplication;
let paysim: PaySimServer;
let browser: PaySimBrowser;
let providers: RegionPaymentProviders;
let webhookUrl: string;
let offsetMs = 0;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const deliveries: string[] = [];

beforeAll(async () => {
  const recording: typeof fetch = (input, init) => {
    if (typeof init?.body === "string") deliveries.push(init.body);
    return fetch(input, init);
  };
  // Payouts settle ~30 s after they are made: the clock is moved instead of waited for.
  paysim = await startPaySimServer({
    fetch: recording,
    now: () => new Date(Date.now() + offsetMs),
  });
  browser = createBrowser(paysim.baseUrl);
  providers = createPaymentProviders({
    PAYMENTS_DRIVER: "live",
    DISBURSEMENT_DRIVER: "live",
    STRIPE_SECRET_KEY: paysim.secretKey,
    STRIPE_WEBHOOK_SECRET: paysim.webhookSecret,
    STRIPE_API_BASE: paysim.baseUrl,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PAYMENT_PROVIDERS)
    .useValue(providers)
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    .overrideProvider(REWARD_CASH_SETTINGS)
    .useValue({ topUpEnabled: false, cashOutRail: "payout" })
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter(), {
    rawBody: true,
  });
  app.useGlobalPipes(new ZodValidationPipe());
  await app.listen(0, "127.0.0.1");
  const address = app.getHttpServer().address() as AddressInfo;
  webhookUrl = `http://127.0.0.1:${String(address.port)}/api/webhooks/stripe`;
  paysim.config.webhookUrl = webhookUrl;
});

afterAll(async () => {
  await app.close();
  await paysim.close();
});

/** Delivers everything due after `ms` more on the simulation's clock. */
async function settle(ms = 0) {
  offsetMs += ms;
  await paysim.tick();
}

const eventsFor = (type: string, needle: string) =>
  deliveries.filter((body) => body.includes(`"type":"${type}"`) && body.includes(needle)).length;

/** Sends a recorded delivery again, freshly signed, as a retrying sender would. */
async function redeliver(type: string, needle: string) {
  const body = deliveries.find((b) => b.includes(`"type":"${type}"`) && b.includes(needle));
  expect(body).toBeDefined();
  const response = await fetch(webhookUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json; charset=utf-8",
      "stripe-signature": signStripePayload(
        body!,
        paysim.webhookSecret,
        Math.floor((Date.now() + offsetMs) / 1000),
      ),
    },
    body: body!,
  });
  expect(response.status).toBeLessThan(300);
}

async function member(bankAccount: string) {
  const session = await sessionFor(app, { jurisdiction: "AU" });
  await writeCashEntry(db, {
    userId: session.userId,
    region: "AU",
    currency: "AUD",
    amountMinor: 3_000,
    kind: "earn",
    externalRef: `test-earn:${randomUUID()}`,
  });
  // Add bank details: the link route, then the simulation's onboarding page.
  const link = await app.inject({
    method: "POST",
    url: "/api/wallet/cash/payout-account/link",
    headers: { cookie: session.cookie },
  });
  expect(link.statusCode).toBe(200);
  const url = link.json<{ url: string }>().url;
  expect(url.startsWith(`${paysim.baseUrl}/connect/onboarding/`)).toBe(true);
  const page = await browser.completeOnboarding(url.split("/").pop() ?? "", {
    bsb: "110000",
    account: bankAccount,
  });
  expect(page.status).toBe(303);
  expect(page.location).toContain("/wallet/cash?payouts=returned");
  await settle(); // account.updated
  const accountRef = (
    await db.execute<{ account_ref: string }>(
      sql`SELECT account_ref FROM reward.member_payout_account WHERE user_id = ${session.userId}`,
    )
  ).rows[0]?.account_ref;
  expect(accountRef).toBeDefined();
  return { ...session, accountRef: accountRef! };
}

async function view(cookie: string) {
  const response = await app.inject({
    method: "GET",
    url: "/api/wallet/cash",
    headers: { cookie },
  });
  return walletCashDetailSchema.parse(response.json());
}

async function cashOut(cookie: string, amountMinor: number): Promise<string> {
  const out = await app.inject({
    method: "POST",
    url: "/api/wallet/cash/requests",
    headers: { cookie, "idempotency-key": `test-${randomUUID()}` },
    payload: { direction: "cash_out", amountMinor },
  });
  expect(out.statusCode).toBe(201);
  return out.json<{ requestId: string }>().requestId;
}

const returnsFor = async (requestId: string) =>
  (
    await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.cash_sim_entry WHERE external_ref = ${`cash-out-return:${requestId}`}`,
    )
  ).rows[0]?.n;

describe("member cash-out through the payment simulation (WP1-T5, WP1-T6)", () => {
  it("adds bank details on the simulation's page, and the account is ready with its last four", async () => {
    const who = await member("000123456");
    const account = await app.inject({
      method: "GET",
      url: "/api/wallet/cash/payout-account",
      headers: { cookie: who.cookie },
    });
    expect(account.json()).toEqual({ state: "ready", bankLast4: "3456" });
  });

  it("pays AUD $10.00 out after the payout delay, once, whatever the webhook does", async () => {
    const who = await member("000123456");
    const requestId = await cashOut(who.cookie, 1_000);
    expect(await app.get(CashPayoutRunner).sweep()).toBeGreaterThanOrEqual(1);
    expect((await view(who.cookie)).requests[0]).toMatchObject({
      requestId,
      state: "pending",
      payout: { status: "payout_pending", bankLast4: "3456" },
    });

    await settle(31_000); // payout.paid
    let cash = await view(who.cookie);
    expect(cash.requests[0]).toMatchObject({ state: "paid", payout: { status: "paid" } });
    expect(cash.availableMinor).toBe(2_000);

    // A second sweep and a replayed payout.paid change nothing.
    await app.get(CashPayoutRunner).sweep();
    await redeliver("payout.paid", who.accountRef);
    cash = await view(who.cookie);
    expect(cash.requests[0]).toMatchObject({ state: "paid", payout: { status: "paid" } });
    expect(cash.availableMinor).toBe(2_000);
    expect(eventsFor("transfer.created", who.accountRef)).toBe(1);
    expect(eventsFor("payout.paid", who.accountRef)).toBe(1);
    const keys = await db.execute<{ transfer_ref: string | null; payout_ref: string | null }>(
      sql`SELECT transfer_ref, payout_ref FROM reward.cash_payout WHERE request_id = ${requestId}`,
    );
    expect(keys.rows[0]?.transfer_ref).toMatch(/^tr_/);
    expect(keys.rows[0]?.payout_ref).toMatch(/^po_/);
  });

  it("returns the cash exactly once when the bank refuses the payout", async () => {
    const who = await member("111111116");
    const requestId = await cashOut(who.cookie, 1_000);
    expect((await view(who.cookie)).availableMinor).toBe(2_000);
    await app.get(CashPayoutRunner).sweep();
    await settle(31_000); // payout.failed (no_account)

    let cash = await view(who.cookie);
    expect(cash.requests[0]).toMatchObject({
      requestId,
      state: "refused",
      payout: { status: "failed" },
    });
    expect(cash.availableMinor).toBe(3_000);
    expect(await returnsFor(requestId)).toBe("1");
    const failure = await db.execute<{ failure_code: string }>(
      sql`SELECT failure_code FROM reward.cash_payout WHERE request_id = ${requestId}`,
    );
    expect(failure.rows[0]?.failure_code).toBe("no_account");

    await redeliver("payout.failed", who.accountRef);
    cash = await view(who.cookie);
    expect(cash.availableMinor).toBe(3_000);
    expect(await returnsFor(requestId)).toBe("1");
  });

  it("after a crash between the transfer and the payout, a restart makes one of each", async () => {
    const who = await member("000123456");
    const requestId = await cashOut(who.cookie, 1_000);
    // The crashed sweep got as far as the transfer; its transaction never committed.
    const driver = providers.AU.payoutAccounts;
    const first = await driver.transfer({
      idempotencyKey: `cash-out:${requestId}:transfer`,
      amountMinor: 1_000,
      currency: "AUD",
      accountRef: who.accountRef,
      reference: `cash-out:${requestId}`,
    });
    expect(first.isOk()).toBe(true);

    await app.get(CashPayoutRunner).sweep(); // the restarted API's sweep
    await settle(31_000);
    expect((await view(who.cookie)).requests[0]).toMatchObject({ requestId, state: "paid" });
    expect(eventsFor("transfer.created", who.accountRef)).toBe(1);
    expect(eventsFor("payout.paid", who.accountRef)).toBe(1);
  });

  it("an account.updated for an account that is not a member's changes nothing", async () => {
    const before = await db.execute<{ n: string }>(
      sql`SELECT (SELECT count(*) FROM reward.member_payout_account) + (SELECT count(*) FROM payment.connected_account) AS n`,
    );
    const stranger = await providers.AU.payoutAccounts.createAccount({
      idempotencyKey: `stranger-${randomUUID()}`,
      reference: "stranger:1",
      kind: "business",
      payoutSchedule: "manual",
    });
    const ref = stranger._unsafeUnwrap().accountRef;
    const link = await providers.AU.payoutAccounts.onboardingLink({
      accountRef: ref,
      returnUrl: "http://127.0.0.1/back",
      refreshUrl: "http://127.0.0.1/again",
      purpose: "onboarding",
    });
    await browser.completeOnboarding(link._unsafeUnwrap().url.split("/").pop() ?? "", {
      bsb: "110000",
      account: "000123456",
    });
    await settle(); // account.updated for the stranger
    expect(eventsFor("account.updated", ref)).toBeGreaterThanOrEqual(1);
    const after = await db.execute<{ n: string }>(
      sql`SELECT (SELECT count(*) FROM reward.member_payout_account) + (SELECT count(*) FROM payment.connected_account) AS n`,
    );
    expect(after.rows[0]?.n).toBe(before.rows[0]?.n);
  });
});
