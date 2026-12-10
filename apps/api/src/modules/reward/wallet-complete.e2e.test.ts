import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cashPoolLedgerSchema } from "@yourtal/contracts/reward/cash-pool";
import { prizeVaultSchema } from "@yourtal/contracts/reward/prize-vault";
import { tradeOfferListSchema } from "@yourtal/contracts/reward/trade";
import { walletActivitySchema } from "@yourtal/contracts/reward/wallet-activity";
import { walletCashDetailSchema } from "@yourtal/contracts/reward/wallet-cash";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor, type TestSession } from "../../shared/testing/session-for";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";
import { CashPoolService } from "./cash/cash-pool.service";
import { WalletCashService } from "./cash/wallet-cash.service";
import { BasketDelivery } from "./delivery/basket-delivery.service";
import { OutletSpends } from "./outlets/outlet-spends";
import { REWARD_CASH_SETTINGS, REWARD_CASH_SIM_ENABLED } from "./reward.tokens";

process.env["COMPETITIONS_STAGING_MODE"] = "true";

/**
 * docs/16 AA end to end over HTTP and Postgres, with the cash simulation on
 * (as on staging): a funded basket is delivered after a first score and a
 * better retry, the pool runs dry while non-cash keeps going, the member
 * cashes out and tops up, spends at a partner outlet with the business's
 * uplift as its own line, trades a prize to another avatar, claims it from
 * the vault, and the campaign's end refunds what is left, reconciled.
 */
let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const key = () => ({ "idempotency-key": `test-${randomUUID()}` });

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(REWARD_CASH_SIM_ENABLED)
    .useValue(true)
    // These journeys predate OD-3 and top up on purpose; the switch-off is in wallet-cash-topup.e2e.
    .overrideProvider(REWARD_CASH_SETTINGS)
    .useValue({ topUpEnabled: true })
    .compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

const linesFor = (competitionId: string) =>
  [
    {
      lineNo: 1,
      kind: "competition_entry",
      title: "Summer draw",
      thresholdCorrect: null,
      competitionId,
    },
    { lineNo: 2, kind: "freebie", title: "Free coffee", thresholdCorrect: 5 },
    { lineNo: 3, kind: "prize", title: "Picnic hamper", thresholdCorrect: null, validDays: 30 },
    { lineNo: 4, kind: "business_points", title: "Bean Club points", thresholdCorrect: null },
    { lineNo: 5, kind: "instant_gift", title: "Tote bag", thresholdCorrect: null, validDays: 14 },
  ].map((line) => ({
    unitsPerViewer: 1,
    maxUnits: null,
    listingId: null,
    competitionId: null,
    validDays: null,
    ...line,
  }));

async function fundedCampaign(deposit: number, perViewer: number) {
  const owner = await sessionFor(app, { jurisdiction: "AU" });
  const businessId = await seedBusinessMembership(db, { userId: owner.userId, role: "owner" });
  const now = Date.now();
  // The basket's competition-entry line enters a real, open draw (WP5-T2).
  const competition = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/competitions`,
    headers: { cookie: owner.cookie, ...key() },
    payload: {
      title: "Summer draw",
      prizeTitle: "Picnic hamper",
      terms: "One entry per member. Adults only. Drawn at random after it closes.",
      opensAt: new Date(now - 3_600_000).toISOString(),
      closesAt: new Date(now + 30 * 86_400_000).toISOString(),
      jurisdiction: "NSW",
    },
  });
  expect(competition.statusCode).toBe(201);
  const LINES = linesFor(competition.json<{ competitionId: string }>().competitionId);
  const created = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/campaigns`,
    headers: { cookie: owner.cookie, ...key() },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Wallet campaign",
      synopsis: "A campaign with a funded basket.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 86_400_000).toISOString(),
    },
  });
  expect(created.statusCode).toBe(201);
  const campaignId = created.json<{ id: string }>().id;
  const base = `/api/${businessId}/studio/campaigns/${campaignId}/basket`;
  const put = await app.inject({
    method: "PUT",
    url: base,
    headers: { cookie: owner.cookie },
    payload: {
      cash: {
        currency: "AUD",
        depositMinor: deposit,
        perViewerMinor: perViewer,
        thresholdCorrect: null,
      },
      lines: LINES,
    },
  });
  expect(put.statusCode).toBe(200);
  const unpaid = await app.inject({
    method: "GET",
    url: `${base}/cash-ledger`,
    headers: { cookie: owner.cookie },
  });
  expect(cashPoolLedgerSchema.parse(unpaid.json()).depositState).toBe("unpaid");
  const paid = await app.inject({
    method: "POST",
    url: `${base}/deposit`,
    headers: { cookie: owner.cookie, ...key() },
  });
  expect(paid.statusCode).toBe(200);
  expect(cashPoolLedgerSchema.parse(paid.json())).toMatchObject({
    depositState: "paid",
    reconciled: true,
  });
  const again = await app.inject({
    method: "POST",
    url: `${base}/deposit`,
    headers: { cookie: owner.cookie, ...key() },
  });
  expect(again.json()).toMatchObject({ code: "deposit_already_paid" });
  // A paid deposit fixes the cash terms.
  const changed = await app.inject({
    method: "PUT",
    url: base,
    headers: { cookie: owner.cookie },
    payload: {
      cash: {
        currency: "AUD",
        depositMinor: deposit * 2,
        perViewerMinor: perViewer,
        thresholdCorrect: null,
      },
      lines: LINES,
    },
  });
  expect(changed.json()).toMatchObject({ code: "deposit_paid" });
  return { owner, businessId, campaignId, base };
}

function deliver(viewer: TestSession, campaignId: string, correct: number) {
  return app.get(BasketDelivery, { strict: false }).deliver({
    userId: viewer.userId,
    region: "AU",
    campaignId,
    scoringRule: "per_question",
    asked: 5,
    correct,
  });
}

async function holdings(viewer: TestSession) {
  const res = await app.inject({
    method: "GET",
    url: "/api/wallet/holdings",
    headers: { cookie: viewer.cookie },
  });
  expect(res.statusCode).toBe(200);
  return walletHoldingsSchema.parse(res.json());
}

describe("basket delivery", () => {
  it("pays the cash share, tops it up on a better retry, issues each line once, and keeps non-cash going", async () => {
    const ctx = await fundedCampaign(4_000, 2_000);
    const a = await sessionFor(app, { jurisdiction: "AU" });

    const first = await deliver(a, ctx.campaignId, 3);
    expect(first).toMatchObject({ cashMinor: 1_200, cashSkip: null });
    expect(first?.lines.map((l) => l.lineNo)).toEqual([1, 3, 4, 5]);
    const retry = await deliver(a, ctx.campaignId, 5);
    expect(retry).toMatchObject({ cashMinor: 800 });
    expect(retry?.lines.map((l) => l.lineNo)).toEqual([2]);
    const replay = await deliver(a, ctx.campaignId, 5);
    expect(replay).toMatchObject({ cashMinor: 0, cashSkip: "already_paid", lines: [] });

    const held = await holdings(a);
    expect(held.cash).toMatchObject({ availableMinor: 2_000 });
    expect(held.freebies).toHaveLength(1);
    expect(held.prizes).toHaveLength(1);
    expect(held.entries).toHaveLength(1);
    expect(held.gifts).toHaveLength(1);
    expect(held.businessPoints).toEqual([
      expect.objectContaining({ programme: "Bean Club points", points: 1 }),
    ]);
    const credited = await db.execute<{ partner_credit_state: string }>(
      sql`SELECT partner_credit_state FROM reward.holding WHERE user_id = ${a.userId} AND kind = 'business_points'`,
    );
    expect(credited.rows[0]?.partner_credit_state).toBe("credited");

    // 4 000 deposit, 2 000 per viewer: the second viewer drains it, the third gets items only.
    const b = await sessionFor(app, { jurisdiction: "AU" });
    expect(await deliver(b, ctx.campaignId, 5)).toMatchObject({ cashMinor: 2_000 });
    const c = await sessionFor(app, { jurisdiction: "AU" });
    const dry = await deliver(c, ctx.campaignId, 5);
    expect(dry).toMatchObject({ cashMinor: 0, cashSkip: "pool_spent" });
    expect(dry?.lines).toHaveLength(5);

    const ledger = await app.inject({
      method: "GET",
      url: `${ctx.base}/cash-ledger`,
      headers: { cookie: ctx.owner.cookie },
    });
    expect(cashPoolLedgerSchema.parse(ledger.json())).toMatchObject({
      paidOutMinor: 4_000,
      heldMinor: 0,
      reconciled: true,
    });
  });
});

describe("the basket a member holds, as the finish screen lists it (WP3-T2)", () => {
  it("lists the gift and the freebie, and a replayed delivery returns the same list and issues nothing twice", async () => {
    const ctx = await fundedCampaign(10_000, 1_000);
    const a = await sessionFor(app, { jurisdiction: "AU" });

    const first = await deliver(a, ctx.campaignId, 3);
    // Attempt 1 is under the freebie's threshold of 5: the gift is listed, the freebie is not yet.
    expect(first?.items.map((item) => item.kind)).toEqual([
      "competition_entry",
      "prize",
      "business_points",
      "instant_gift",
    ]);
    const better = await deliver(a, ctx.campaignId, 5);
    expect(better?.items).toEqual(
      expect.arrayContaining([
        { kind: "instant_gift", title: "Tote bag", quantity: 1, simulated: false },
        { kind: "freebie", title: "Free coffee", quantity: 1, simulated: false },
      ]),
    );
    // The draw runs as a staging simulation here, so its entry carries the Demo marker.
    expect(better?.items.find((item) => item.kind === "competition_entry")?.simulated).toBe(true);

    const issued = async () =>
      (
        await db.execute<{ issued_units: string }>(
          sql`SELECT issued_units FROM reward.basket_line WHERE campaign_id = ${ctx.campaignId} ORDER BY line_no`,
        )
      ).rows.map((row) => row.issued_units);
    const before = await issued();
    const replay = await deliver(a, ctx.campaignId, 5);
    expect(replay?.items).toEqual(better?.items);
    expect(await issued()).toEqual(before);
    const gifts = await db.execute(
      sql`SELECT 1 FROM reward.holding WHERE user_id = ${a.userId} AND campaign_id = ${ctx.campaignId} AND kind = 'instant_gift'`,
    );
    expect(gifts.rows).toHaveLength(1);
    // Reading back without delivering gives the same list (what a replayed `complete` returns).
    expect(
      await app.get(BasketDelivery, { strict: false }).heldItems(a.userId, ctx.campaignId),
    ).toEqual(better?.items);
  });
});

describe("the wallet with cash", () => {
  it("cashes out, tops up, spends at a partner outlet, trades a prize and claims it, and refunds at the end", async () => {
    const ctx = await fundedCampaign(10_000, 5_000);
    const a = await sessionFor(app, { jurisdiction: "AU" });
    const b = await sessionFor(app, { jurisdiction: "AU" });
    await deliver(a, ctx.campaignId, 5);

    // Cash-out: below the minimum is refused; a valid one is pending, then paid.
    const low = await app.inject({
      method: "POST",
      url: "/api/wallet/cash/requests",
      headers: { cookie: a.cookie, ...key() },
      payload: { direction: "cash_out", amountMinor: 500 },
    });
    expect(low.json()).toMatchObject({ code: "below_minimum" });
    const out = await app.inject({
      method: "POST",
      url: "/api/wallet/cash/requests",
      headers: { cookie: a.cookie, ...key() },
      payload: { direction: "cash_out", amountMinor: 1_000 },
    });
    expect(out.statusCode).toBe(201);
    expect(out.json()).toMatchObject({ state: "pending", identityCheck: "passed" });
    const topUp = await app.inject({
      method: "POST",
      url: "/api/wallet/cash/requests",
      headers: { cookie: a.cookie, ...key() },
      payload: { direction: "top_up", amountMinor: 700 },
    });
    expect(topUp.json()).toMatchObject({ state: "pending", identityCheck: "not_needed" });
    await app
      .get(WalletCashService, { strict: false })
      .settleDue(a.userId, new Date(Date.now() + 60_000));
    const cash = walletCashDetailSchema.parse(
      (
        await app.inject({ method: "GET", url: "/api/wallet/cash", headers: { cookie: a.cookie } })
      ).json(),
    );
    expect(cash.availableMinor).toBe(5_000 - 1_000 + 700);
    expect(cash.requests.map((r) => r.state)).toEqual(["paid", "paid"]);

    // A partner outlet whose business has 300 of uplift budget left.
    const outletBusiness = await seedBusinessMembership(db, {
      userId: ctx.owner.userId,
      role: "owner",
    });
    await db.execute(sql`
      INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency, uplift_budget_minor)
      VALUES ('AU', ${outletBusiness}, ${`Test outlet ${randomUUID().slice(0, 8)}`}, 'Fremantle', 10000, 'AUD', 300)`);
    const outlets = await app.inject({
      method: "GET",
      url: "/api/wallet/outlets",
      headers: { cookie: a.cookie },
    });
    const outlet = outlets
      .json<{ outlets: { outletId: string; businessId: string }[] }>()
      .outlets.find((o) => o.businessId === outletBusiness);
    expect(outlet).toBeDefined();
    const spend = await app.inject({
      method: "POST",
      url: `/api/wallet/outlets/${outlet!.outletId}/spends`,
      headers: { cookie: a.cookie, ...key() },
      payload: { amountMinor: 500 },
    });
    expect(spend.statusCode).toBe(201);
    const issued = spend.json<{ code: string; funding: Record<string, number> }>();
    expect(issued.funding).toMatchObject({
      memberCashMinor: 500,
      businessUpliftMinor: 300,
      counterValueMinor: 800,
    });
    const counter = new OutletSpends(db);
    expect(await counter.lookup(randomUUID(), issued.code)).toBe("spend_not_found");
    const captured = await counter.capture(outletBusiness, "device-test", issued.code);
    expect(captured).toMatchObject({ state: "captured" });
    expect(await counter.capture(outletBusiness, "device-test", issued.code)).toMatchObject({
      state: "captured",
    });
    const afterSpend = walletCashDetailSchema.parse(
      (
        await app.inject({ method: "GET", url: "/api/wallet/cash", headers: { cookie: a.cookie } })
      ).json(),
    );
    expect(afterSpend.availableMinor).toBe(4_700 - 500);

    // Trade the prize to B by avatar name; B accepts and claims it from the vault.
    const avatarB = await app.inject({
      method: "GET",
      url: "/api/avatar/me",
      headers: { cookie: b.cookie },
    });
    const bName = avatarB.json<{ name: string }>().name;
    await app.inject({ method: "GET", url: "/api/avatar/me", headers: { cookie: a.cookie } });
    const prize = (await holdings(a)).prizes[0]!;
    const offer = await app.inject({
      method: "POST",
      url: "/api/wallet/trades",
      headers: { cookie: a.cookie, ...key() },
      payload: {
        itemKind: "prize",
        itemId: prize.holdingId,
        recipientAvatarName: bName,
        priceMinor: 200,
      },
    });
    expect(offer.statusCode).toBe(201);
    expect(JSON.stringify(offer.json())).not.toContain(b.email);
    const offerId = offer.json<{ offerId: string }>().offerId;
    const twice = await app.inject({
      method: "POST",
      url: "/api/wallet/trades",
      headers: { cookie: a.cookie, ...key() },
      payload: {
        itemKind: "prize",
        itemId: prize.holdingId,
        recipientAvatarName: bName,
        priceMinor: null,
      },
    });
    expect(twice.json()).toMatchObject({ code: "item_already_offered" });
    const broke = await app.inject({
      method: "POST",
      url: `/api/wallet/trades/${offerId}/accept`,
      headers: { cookie: b.cookie, ...key() },
    });
    expect(broke.json()).toMatchObject({ code: "insufficient_cash" });
    await app.inject({
      method: "POST",
      url: "/api/wallet/cash/requests",
      headers: { cookie: b.cookie, ...key() },
      payload: { direction: "top_up", amountMinor: 500 },
    });
    await app
      .get(WalletCashService, { strict: false })
      .settleDue(b.userId, new Date(Date.now() + 60_000));
    const accepted = await app.inject({
      method: "POST",
      url: `/api/wallet/trades/${offerId}/accept`,
      headers: { cookie: b.cookie, ...key() },
    });
    expect(accepted.json()).toMatchObject({ state: "accepted", direction: "received" });
    const trades = tradeOfferListSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/trades",
          headers: { cookie: a.cookie },
        })
      ).json(),
    );
    expect(trades.offers[0]?.audit.map((e) => e.event)).toEqual([
      "offered",
      "accepted",
      "delivered",
    ]);
    expect(trades.offers[0]?.counterpartAvatar).toBe(bName);
    expect((await holdings(b)).prizes).toHaveLength(1);

    const vault = prizeVaultSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/prizes",
          headers: { cookie: b.cookie },
        })
      ).json(),
    );
    expect(vault.prizes[0]).toMatchObject({ step: "to_claim", daysLeft: 30 });
    const claim = (action: string) =>
      app.inject({
        method: "POST",
        url: `/api/wallet/prizes/${prize.holdingId}/claim`,
        headers: { cookie: b.cookie, ...key() },
        payload: { action },
      });
    expect((await claim("mark_received")).json()).toMatchObject({ code: "step_not_allowed" });
    expect((await claim("confirm_details")).json()).toMatchObject({ step: "with_business" });
    expect((await claim("mark_received")).json()).toMatchObject({
      step: "received",
      state: "used",
    });

    const activity = walletActivitySchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/activity",
          headers: { cookie: b.cookie },
        })
      ).json(),
    );
    const events = activity.items.flatMap((i) => (i.type === "item" ? [i.event] : [i.kind]));
    expect(events).toEqual(
      expect.arrayContaining(["received", "claim_started", "claimed", "top_up", "trade_out"]),
    );

    // The campaign ends: what is left goes back, once, and the rows reconcile.
    await db.execute(
      sql`UPDATE campaign.campaigns SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute' WHERE id = ${ctx.campaignId}`,
    );
    const pools = app.get(CashPoolService, { strict: false });
    expect(await pools.refundEnded()).toBeGreaterThanOrEqual(1);
    const ledger = cashPoolLedgerSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: `${ctx.base}/cash-ledger`,
          headers: { cookie: ctx.owner.cookie },
        })
      ).json(),
    );
    expect(ledger).toMatchObject({
      paidOutMinor: 5_000,
      refundedMinor: 5_000,
      heldMinor: 0,
      settled: true,
      reconciled: true,
    });
    expect(await deliver(b, ctx.campaignId, 5)).toMatchObject({
      cashMinor: 0,
      cashSkip: "deposit_unfunded",
    });
  });
});
