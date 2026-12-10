import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { rewardBasketSchema } from "@yourtal/contracts/reward/reward-basket";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { DrizzleBasketRepository } from "./persistence/drizzle-basket.repository";
import { sessionFor } from "../../shared/testing/session-for";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";

/**
 * docs/16 X over HTTP and Postgres: the basket round trip and its rows, the
 * cash refusal with the simulation off (the default), and the all-holdings
 * wallet. Runs in CI's Integration job; not run on the authoring machine
 * (no local Postgres or Cerbos).
 */
let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

async function draft() {
  const session = await sessionFor(app, { jurisdiction: "AU" });
  const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
  const now = Date.now();
  const created = await app.inject({
    method: "POST",
    url: `/api/${businessId}/studio/campaigns`,
    headers: { cookie: session.cookie, "idempotency-key": `test-${randomUUID()}` },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Basket campaign",
      synopsis: "A campaign with a reward basket.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 24 * 60 * 60 * 1000).toISOString(),
    },
  });
  expect(created.statusCode).toBe(201);
  return { cookie: session.cookie, businessId, campaignId: created.json<{ id: string }>().id };
}

const LINES = [
  {
    lineNo: 1,
    kind: "prize",
    title: "Summer hamper",
    unitsPerViewer: 1,
    thresholdCorrect: null,
    maxUnits: null,
    listingId: null,
    validDays: null,
  },
  {
    lineNo: 2,
    kind: "freebie",
    title: "Free coffee",
    unitsPerViewer: 1,
    thresholdCorrect: 4,
    maxUnits: 100,
    listingId: null,
    validDays: 30,
  },
];

describe("the reward basket", () => {
  it("stores non-cash lines for a draft and reads them back", async () => {
    const ctx = await draft();
    const url = `/api/${ctx.businessId}/studio/campaigns/${ctx.campaignId}/basket`;
    const empty = await app.inject({ method: "GET", url, headers: { cookie: ctx.cookie } });
    expect(empty.statusCode).toBe(200);
    expect(rewardBasketSchema.parse(empty.json())).toMatchObject({ cash: null, lines: [] });

    const put = await app.inject({
      method: "PUT",
      url,
      headers: { cookie: ctx.cookie },
      payload: { cash: null, lines: LINES },
    });
    expect(put.statusCode).toBe(200);
    expect(rewardBasketSchema.parse(put.json()).lines.map((l) => l.kind)).toEqual([
      "prize",
      "freebie",
    ]);
    const rows = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM reward.basket_line WHERE campaign_id = ${ctx.campaignId}`,
    );
    expect(Number(rows.rows[0]?.n)).toBe(2);
  });

  it("saves and returns handover methods and a points label, and reads old lines as counter", async () => {
    const ctx = await draft();
    const url = `/api/${ctx.businessId}/studio/campaigns/${ctx.campaignId}/basket`;
    const lines = [
      { ...LINES[1], lineNo: 1, handoverMethods: ["post", "email"] },
      { ...LINES[0], lineNo: 2, handoverMethods: ["counter", "email"] },
      {
        ...LINES[0],
        lineNo: 3,
        kind: "business_points",
        title: "Bean Club",
        pointsLabel: "beans",
      },
      // No methods at all: an older client.
      { ...LINES[0], lineNo: 4, kind: "instant_gift", title: "Tote bag" },
    ];
    const put = await app.inject({
      method: "PUT",
      url,
      headers: { cookie: ctx.cookie },
      payload: { cash: null, lines },
    });
    expect(put.statusCode, put.body).toBe(200);
    const get = await app.inject({ method: "GET", url, headers: { cookie: ctx.cookie } });
    const view = rewardBasketSchema.parse(get.json());
    expect(view.lines.map((l) => l.handoverMethods)).toEqual([
      ["post", "email"],
      ["counter", "email"],
      ["counter"],
      ["counter"],
    ]);
    expect(view.lines.map((l) => l.pointsLabel)).toEqual([null, null, "beans", null]);
    // The picker flag is off by default, yet the choice was stored.
    expect(view.handoversAvailable).toBe(false);

    const refused = await app.inject({
      method: "PUT",
      url,
      headers: { cookie: ctx.cookie },
      payload: { cash: null, lines: [{ ...lines[2], handoverMethods: ["post"] }] },
    });
    expect(refused.statusCode).toBe(400);
  });

  it("refuses a cash pool while the simulation is off (the default)", async () => {
    const ctx = await draft();
    const put = await app.inject({
      method: "PUT",
      url: `/api/${ctx.businessId}/studio/campaigns/${ctx.campaignId}/basket`,
      headers: { cookie: ctx.cookie },
      payload: {
        cash: {
          currency: "AUD",
          depositMinor: 10_000,
          perViewerMinor: 100,
          thresholdCorrect: null,
        },
        lines: [],
      },
    });
    expect(put.statusCode).toBe(409);
    expect(put.json()).toMatchObject({ code: "cash_sim_disabled" });
  });

  it("writes under the campaign row's lock, so a submit cannot land between check and write", async () => {
    const ctx = await draft();
    const repo = new DrizzleBasketRepository(db);
    let written = false;
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => (locked = resolve));
    // Stands in for a submit: holds the campaign row the way an UPDATE of its state would.
    const submit = db.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT id FROM campaign.campaigns WHERE id = ${ctx.campaignId} FOR UPDATE`,
      );
      locked();
      await held;
    });
    await lockTaken;
    const replacing = repo
      .replace({ campaignId: ctx.campaignId, region: "AU", cash: null, lines: [] })
      .then((result) => {
        written = true;
        return result;
      });
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(written).toBe(false);
    release();
    await submit;
    expect(await replacing).toMatchObject({ campaignId: ctx.campaignId, lines: [] });
  });

  it("is another business's campaign: not found", async () => {
    const ctx = await draft();
    const other = await draft();
    const get = await app.inject({
      method: "GET",
      url: `/api/${other.businessId}/studio/campaigns/${ctx.campaignId}/basket`,
      headers: { cookie: other.cookie },
    });
    expect([403, 404]).toContain(get.statusCode);
  });
});

describe("GET /api/wallet/holdings", () => {
  it("answers every group for a new viewer, with cash left out", async () => {
    const viewer = await sessionFor(app, { jurisdiction: "AU" });
    const res = await app.inject({
      method: "GET",
      url: "/api/wallet/holdings",
      headers: { cookie: viewer.cookie },
    });
    expect(res.statusCode).toBe(200);
    const wallet = walletHoldingsSchema.parse(res.json());
    expect(wallet.cash).toBeNull();
    expect(wallet.freebies).toEqual([]);
    expect(wallet.businessPoints).toEqual([]);
  });

  it("shows a holding the viewer was given, and never another viewer's", async () => {
    const viewer = await sessionFor(app, { jurisdiction: "AU" });
    const other = await sessionFor(app, { jurisdiction: "AU" });
    await db.execute(sql`
      INSERT INTO reward.holding (user_id, region, kind, business_id, title, quantity, external_ref)
      VALUES (${viewer.userId}, 'AU', 'prize', 'biz-e2e', 'Weekend away', 1, ${`e2e-${randomUUID()}`})`);
    const mine = walletHoldingsSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/holdings",
          headers: { cookie: viewer.cookie },
        })
      ).json(),
    );
    expect(mine.prizes.map((p) => p.title)).toEqual(["Weekend away"]);
    const theirs = walletHoldingsSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/holdings",
          headers: { cookie: other.cookie },
        })
      ).json(),
    );
    expect(theirs.prizes).toEqual([]);
  });

  it("refuses an anonymous caller", async () => {
    const res = await app.inject({ method: "GET", url: "/api/wallet/holdings" });
    expect([401, 403]).toContain(res.statusCode);
  });
});
