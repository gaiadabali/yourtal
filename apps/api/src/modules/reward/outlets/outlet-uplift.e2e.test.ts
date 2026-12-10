import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cashPoolLedgerSchema } from "@yourtal/contracts/reward/cash-pool";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { seedBusinessMembership } from "../../../shared/testing/seed-business-membership";
import { writeCashEntry } from "../cash/cash-book";
import { CashPoolService } from "../cash/cash-pool.service";
import { PARTNER_OUTLETS, REWARD_CASH_SIM_ENABLED } from "../reward.tokens";
import { OutletSpends } from "./outlet-spends";

/**
 * WP2-T4 (AA4, OD-6): the outlet uplift is paid from the business's live campaign budgets, the
 * campaign ending soonest first, and the end of a campaign refunds what is left, reconciled.
 * Drives the services over real Postgres; the deposit route goes over HTTP.
 */
let app: NestFastifyApplication;
interface Ctx {
  owner: TestSession;
  businessId: string;
}
let ctx: Ctx;
let pools: CashPoolService;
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
  pools = app.get(CashPoolService, { strict: false });
  ctx = await newBusiness();
});

afterAll(async () => {
  await app.close();
});

/** A business of its own, so one test's pools never mix into another's. */
async function newBusiness(): Promise<Ctx> {
  const owner = await sessionFor(app, { jurisdiction: "AU" });
  const businessId = await seedBusinessMembership(db, { userId: owner.userId, role: "owner" });
  return { owner, businessId };
}

/** A funded campaign with an uplift line, live and ending in `endsInDays`. */
async function liveCampaign(
  { owner, businessId }: Ctx,
  endsInDays: number,
  upliftMinor: number | null,
) {
  const now = Date.now();
  const created = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/campaigns`,
    headers: { cookie: owner.cookie, ...key() },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Uplift campaign",
      synopsis: "A campaign whose budget pays the outlet uplift.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + endsInDays * DAY).toISOString(),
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
      cash: { currency: "AUD", depositMinor: 10_000, perViewerMinor: 100, thresholdCorrect: null },
      lines: [],
    },
  });
  expect(put.statusCode).toBe(200);
  const paid = await app.inject({
    method: "POST",
    url: `${base}/deposit`,
    headers: { cookie: owner.cookie, ...key() },
    ...(upliftMinor === null ? {} : { payload: { upliftMinor } }),
  });
  expect(paid.statusCode).toBe(200);
  // draft -> in_review -> live: the lifecycle trigger allows no shortcut, and past draft the media must be there.
  await db.execute(sql`UPDATE campaign.campaigns
      SET lifecycle_state = 'in_review', poster_url = 'https://example.test/poster.jpg',
          teaser_url = 'https://example.test/teaser.m3u8', hls_url = 'https://example.test/hls.m3u8',
          aspect = '16:9', estimated_bytes = 1000000, estimated_data_mb = 5,
          reward_points = 10, question_count = 0, scoring_rule = 'base_only'
    WHERE id = ${campaignId}`);
  await db.execute(
    sql`UPDATE campaign.campaigns SET lifecycle_state = 'live' WHERE id = ${campaignId}`,
  );
  return { campaignId, base };
}

async function newOutlet(businessId: string, upliftBps: number) {
  const rows = await db.execute<{ id: string }>(sql`
    INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency)
    VALUES ('AU', ${businessId}, ${`Outlet ${randomUUID().slice(0, 8)}`}, '3000', ${upliftBps}, 'AUD') RETURNING id`);
  return rows.rows[0]!.id;
}

async function memberWithCash(amountMinor: number): Promise<string> {
  const userId = `uplift-${randomUUID()}`;
  await writeCashEntry(db, {
    userId,
    region: "AU",
    currency: "AUD",
    amountMinor,
    kind: "top_up",
    externalRef: `uplift-topup:${userId}`,
  });
  return userId;
}

const basketRow = async (campaignId: string) =>
  (
    await db.execute<{ spent: string; refunded: string; deposit: string }>(sql`
      SELECT uplift_spent_minor AS spent, uplift_refunded_minor AS refunded, uplift_deposit_minor AS deposit
        FROM reward.campaign_basket WHERE campaign_id = ${campaignId}`)
  ).rows[0]!;

describe("the uplift line on the deposit", () => {
  it("sets the uplift aside once, as its own reconciled line", async () => {
    const { owner } = ctx;
    const { campaignId, base } = await liveCampaign(ctx, 5, 1_000);
    const ledger = cashPoolLedgerSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: `${base}/cash-ledger`,
          headers: { cookie: owner.cookie },
        })
      ).json(),
    );
    expect(ledger).toMatchObject({
      reconciled: true,
      uplift: {
        enabled: true,
        depositMinor: 1_000,
        spentMinor: 0,
        refundedMinor: 0,
        heldMinor: 1_000,
      },
    });
    expect(ledger.events.map((e) => e.kind).sort()).toEqual(["deposit", "uplift_deposit"]);
    const again = await app.inject({
      method: "POST",
      url: `${base}/deposit`,
      headers: { cookie: owner.cookie, ...key() },
      payload: { upliftMinor: 500 },
    });
    expect(again.json()).toMatchObject({ code: "uplift_already_funded" });
    expect((await basketRow(campaignId)).deposit).toBe("1000");
    const bad = await app.inject({
      method: "POST",
      url: `${base}/deposit`,
      headers: { cookie: owner.cookie, ...key() },
      payload: { upliftMinor: -5 },
    });
    expect(bad.statusCode).toBe(400);
  });

  it("can be added after a plain deposit, once", async () => {
    const { owner } = ctx;
    const { campaignId, base } = await liveCampaign(ctx, 5, null);
    expect((await basketRow(campaignId)).deposit).toBe("0");
    const late = await app.inject({
      method: "POST",
      url: `${base}/deposit`,
      headers: { cookie: owner.cookie, ...key() },
      payload: { upliftMinor: 400 },
    });
    expect(late.statusCode).toBe(200);
    expect(cashPoolLedgerSchema.parse(late.json())).toMatchObject({
      reconciled: true,
      uplift: { depositMinor: 400, heldMinor: 400 },
    });
    const plain = await app.inject({
      method: "POST",
      url: `${base}/deposit`,
      headers: { cookie: owner.cookie, ...key() },
    });
    expect(plain.json()).toMatchObject({ code: "deposit_already_paid" });
  });
});

describe("outlet spends draw the uplift from the campaign budget", () => {
  it("draws from the campaign ending soonest first, then the next", async () => {
    const bz = await newBusiness();
    const biz = bz.businessId;
    {
      const later = await liveCampaign(bz, 10, 1_000);
      const soon = await liveCampaign(bz, 2, 300);
      const outlet = await newOutlet(biz, 10_000);
      const userId = await memberWithCash(1_000);
      const spends = new OutletSpends(db, undefined, true);
      const issued = await spends.create(userId, "AU", outlet, 500);
      if (typeof issued === "string") throw new Error(issued);
      expect(issued.funding).toMatchObject({ businessUpliftMinor: 500, counterValueMinor: 1_000 });
      const preview = await spends.lookup(biz, issued.code!);
      expect(preview).toMatchObject({ funding: { businessUpliftMinor: 500 } });
      const done = await spends.capture(biz, "device-1", issued.code!);
      expect(done).toMatchObject({ state: "captured", funding: { businessUpliftMinor: 500 } });
      expect(await basketRow(soon.campaignId)).toMatchObject({ spent: "300" });
      expect(await basketRow(later.campaignId)).toMatchObject({ spent: "200" });
      const funded = await db.execute<{ campaign_id: string }>(
        sql`SELECT campaign_id FROM reward.outlet_spend WHERE id = ${issued.spendId}`,
      );
      expect(funded.rows[0]?.campaign_id).toBe(soon.campaignId);
      const events = await db.execute<{ campaign_id: string; amount_minor: string }>(sql`
        SELECT campaign_id, amount_minor FROM reward.cash_pool_event WHERE kind = 'uplift'
           AND campaign_id IN (${soon.campaignId}, ${later.campaignId}) ORDER BY amount_minor`);
      expect(events.rows.map((e) => Number(e.amount_minor))).toEqual([200, 300]);
      // A replay of the code draws nothing more.
      await spends.capture(biz, "device-1", issued.code!);
      expect(await basketRow(soon.campaignId)).toMatchObject({ spent: "300" });
      // Both pools still reconcile.
      for (const c of [soon, later]) {
        const ledger = await pools.ledger(biz, c.campaignId);
        expect(typeof ledger === "string" ? ledger : ledger.reconciled).toBe(true);
      }
    }
  });

  it("keeps spent + refunded within the deposit across 20 captures at once", async () => {
    const bz = await newBusiness();
    const biz = bz.businessId;
    {
      const a = await liveCampaign(bz, 3, 1_000);
      const b = await liveCampaign(bz, 6, 700);
      const outlet = await newOutlet(biz, 10_000);
      const spends = new OutletSpends(db, undefined, true);
      const codes: string[] = [];
      for (let i = 0; i < 20; i += 1) {
        const issued = await spends.create(await memberWithCash(500), "AU", outlet, 200);
        if (typeof issued === "string") throw new Error(issued);
        codes.push(issued.code!);
      }
      // 20 x 200 = 4,000 wanted against 1,700 held.
      const results = await Promise.all(
        codes.map((code, i) => spends.capture(biz, `dev-${String(i)}`, code)),
      );
      let drawn = 0;
      for (const result of results) {
        if (typeof result === "string") throw new Error(result);
        expect(result.state).toBe("captured");
        drawn += result.funding.businessUpliftMinor;
      }
      expect(drawn).toBe(1_700);
      for (const [c, deposit] of [
        [a, 1_000],
        [b, 700],
      ] as const) {
        const row = await basketRow(c.campaignId);
        expect(Number(row.spent)).toBe(deposit);
        expect(Number(row.spent) + Number(row.refunded)).toBeLessThanOrEqual(Number(row.deposit));
        const ledger = await pools.ledger(biz, c.campaignId);
        expect(typeof ledger === "string" ? ledger : ledger.reconciled).toBe(true);
      }
      // Nothing is left: the next member's code shows AUD $1 is worth AUD $1, before they confirm.
      const empty = await spends.create(await memberWithCash(500), "AU", outlet, 200);
      if (typeof empty === "string") throw new Error(empty);
      expect(empty.funding).toMatchObject({ businessUpliftMinor: 0, counterValueMinor: 200 });
      const listed = await spends.listOutlets("AU");
      expect(listed.find((o) => o.outletId === outlet)?.upliftBudgetLeftMinor).toBe(0);
    }
  });

  it("shows the counter what would land when the pool has run down since the code was made", async () => {
    const bz = await newBusiness();
    const biz = bz.businessId;
    {
      await liveCampaign(bz, 4, 300);
      const outlet = await newOutlet(biz, 10_000);
      const spends = new OutletSpends(db, undefined, true);
      const first = await spends.create(await memberWithCash(500), "AU", outlet, 300);
      const second = await spends.create(await memberWithCash(500), "AU", outlet, 300);
      if (typeof first === "string" || typeof second === "string") throw new Error("create");
      await spends.capture(biz, "dev", first.code!);
      expect(await spends.lookup(biz, second.code!)).toMatchObject({
        funding: { memberCashMinor: 300, businessUpliftMinor: 0, counterValueMinor: 300 },
      });
    }
  });

  it("does not draw from an ended campaign", async () => {
    const bz = await newBusiness();
    const biz = bz.businessId;
    {
      const ended = await liveCampaign(bz, 4, 300);
      await db.execute(
        sql`UPDATE campaign.campaigns SET lifecycle_state = 'ended' WHERE id = ${ended.campaignId}`,
      );
      const outlet = await newOutlet(biz, 10_000);
      const issued = await new OutletSpends(db, undefined, true).create(
        await memberWithCash(500),
        "AU",
        outlet,
        200,
      );
      if (typeof issued === "string") throw new Error(issued);
      expect(issued.funding.businessUpliftMinor).toBe(0);
    }
  });
});

describe("when the campaign ends", () => {
  it("refunds the unspent uplift with the cash, once, and the pool still reconciles", async () => {
    const bz = await newBusiness();
    const biz = bz.businessId;
    {
      const c = await liveCampaign(bz, 2, 1_000);
      const outlet = await newOutlet(biz, 10_000);
      const spends = new OutletSpends(db, undefined, true);
      const issued = await spends.create(await memberWithCash(500), "AU", outlet, 300);
      if (typeof issued === "string") throw new Error(issued);
      await spends.capture(biz, "dev", issued.code!);
      await db.execute(
        sql`UPDATE campaign.campaigns SET starts_at = now() - interval '2 days', ends_at = now() - interval '1 minute' WHERE id = ${c.campaignId}`,
      );
      expect(await pools.refundEnded()).toBeGreaterThanOrEqual(1);
      expect(await basketRow(c.campaignId)).toMatchObject({
        spent: "300",
        refunded: "700",
        deposit: "1000",
      });
      const ledger = await pools.ledger(biz, c.campaignId);
      if (typeof ledger === "string") throw new Error(ledger);
      expect(ledger).toMatchObject({
        reconciled: true,
        settled: true,
        uplift: { spentMinor: 300, refundedMinor: 700, heldMinor: 0 },
      });
      expect(ledger.events.filter((e) => e.kind === "uplift_refund")).toHaveLength(1);
      // A second sweep adds nothing.
      await pools.refundEnded();
      expect((await basketRow(c.campaignId)).refunded).toBe("700");
      // And the capture that comes too late draws nothing from it.
      const late = await spends.create(await memberWithCash(500), "AU", outlet, 100);
      if (typeof late === "string") throw new Error(late);
      expect(late.funding.businessUpliftMinor).toBe(0);
    }
  });
});
