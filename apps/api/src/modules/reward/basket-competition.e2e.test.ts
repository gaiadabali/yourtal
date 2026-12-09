import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { studioCompetitionSchema } from "@yourtal/contracts/competition/competition";
import { entriesDigestOf } from "@yourtal/contracts/competition/draw";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor, type TestSession } from "../../shared/testing/session-for";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";
import { BasketDelivery } from "./delivery/basket-delivery.service";

/**
 * WP5-T2: a basket `competition_entry` line enters a real draw. Before the fix the delivery wrote
 * a holding the draw never read (`basket:<campaign>:<line>:<user>`), so members held entries that
 * could not win. Here three members finish a campaign whose basket names an open competition:
 * each gets exactly one entry, the business's draw includes all three, and their holdings are
 * `used` once it has run. Staging mode is switched on for this file only.
 */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const HOUR = 60 * 60 * 1000;
const key = () => ({ "idempotency-key": `test-${randomUUID()}` });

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

async function business(region: "AU" | "ID" = "AU") {
  const owner = await sessionFor(app, { jurisdiction: region });
  const businessId = await seedBusinessMembership(db, {
    userId: owner.userId,
    role: "owner",
    region,
  });
  return { owner, businessId };
}

async function openCompetition(ctx: { owner: TestSession; businessId: string }) {
  const created = await app.inject({
    method: "POST",
    url: `/api/${ctx.businessId}/studio/competitions`,
    headers: { cookie: ctx.owner.cookie, ...key() },
    payload: {
      title: "Win a weekend away",
      prizeTitle: "Two nights for two",
      terms: "One entry per member. Adults only. Drawn at random after it closes.",
      opensAt: new Date(Date.now() - HOUR).toISOString(),
      closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
      jurisdiction: "NSW",
    },
  });
  expect(created.statusCode).toBe(201);
  return studioCompetitionSchema.parse(created.json()).competitionId;
}

async function campaign(ctx: { owner: TestSession; businessId: string }) {
  const now = Date.now();
  const created = await app.inject({
    method: "POST",
    url: `/api/${ctx.businessId}/studio/campaigns`,
    headers: { cookie: ctx.owner.cookie, ...key() },
    payload: {
      kind: "long_form",
      format: "video",
      title: "Entry campaign",
      synopsis: "A campaign whose basket enters a draw.",
      durationSeconds: 20 * 60,
      contentCategory: "food-and-drink",
      audience: "all_ages",
      startsAt: new Date(now).toISOString(),
      endsAt: new Date(now + 30 * 24 * HOUR).toISOString(),
    },
  });
  expect(created.statusCode).toBe(201);
  return created.json<{ id: string }>().id;
}

const entryLine = (competitionId: string | null) => ({
  lineNo: 1,
  kind: "competition_entry",
  title: "Weekend draw",
  unitsPerViewer: 1,
  thresholdCorrect: null,
  maxUnits: null,
  listingId: null,
  competitionId,
  validDays: null,
});

function putBasket(
  ctx: { owner: TestSession; businessId: string },
  campaignId: string,
  lines: readonly object[],
) {
  return app.inject({
    method: "PUT",
    url: `/api/${ctx.businessId}/studio/campaigns/${campaignId}/basket`,
    headers: { cookie: ctx.owner.cookie },
    payload: { cash: null, lines },
  });
}

function deliver(viewer: TestSession, campaignId: string) {
  return app.get(BasketDelivery, { strict: false }).deliver({
    userId: viewer.userId,
    region: "AU",
    campaignId,
    scoringRule: "per_question",
    asked: 5,
    correct: 5,
  });
}

const entriesOf = async (competitionId: string) =>
  (
    await db.execute<{ id: string; user_id: string }>(
      sql`SELECT id, user_id FROM competition.entry WHERE competition_id = ${competitionId} ORDER BY entered_at, id`,
    )
  ).rows;

const holdingsOf = async (userId: string) =>
  (
    await db.execute<{ external_ref: string; state: string; campaign_id: string | null }>(
      sql`SELECT external_ref, state, campaign_id::text AS campaign_id FROM reward.holding
           WHERE user_id = ${userId} AND kind = 'competition_entry'`,
    )
  ).rows;

describe("a basket competition-entry line", () => {
  it("saves only when it names an open competition of this business", async () => {
    const mine = await business();
    const other = await business();
    const campaignId = await campaign(mine);
    const own = await openCompetition(mine);

    expect((await putBasket(mine, campaignId, [entryLine(null)])).statusCode).toBe(400);
    expect(
      (await putBasket(mine, campaignId, [{ ...entryLine(own), unitsPerViewer: 2 }])).statusCode,
    ).toBe(400);
    const foreign = await putBasket(mine, campaignId, [entryLine(await openCompetition(other))]);
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({ code: "competition_not_found" });
    const missing = await putBasket(mine, campaignId, [entryLine(randomUUID())]);
    expect(missing.statusCode).toBe(404);

    const saved = await putBasket(mine, campaignId, [entryLine(own)]);
    expect(saved.statusCode).toBe(200);
    expect(saved.json<{ lines: { competitionId: string }[] }>().lines[0]?.competitionId).toBe(own);

    await db.execute(sql`UPDATE competition.competition SET state = 'cancelled' WHERE id = ${own}`);
    const cancelled = await putBasket(mine, campaignId, [entryLine(own)]);
    expect(cancelled.statusCode).toBe(409);
    expect(cancelled.json()).toMatchObject({ code: "competition_not_open" });
  });

  it("puts each member who finishes into the draw once, and the draw uses their entries", async () => {
    const ctx = await business();
    const competitionId = await openCompetition(ctx);
    const campaignId = await campaign(ctx);
    expect((await putBasket(ctx, campaignId, [entryLine(competitionId)])).statusCode).toBe(200);
    const members = await Promise.all([0, 1, 2].map(() => sessionFor(app, { jurisdiction: "AU" })));

    for (const member of members) {
      const plan = await deliver(member, campaignId);
      expect(plan?.lines.map((l) => l.lineNo)).toEqual([1]);
    }
    // A retry, and a replay of the same score, give nothing more.
    for (const member of members) {
      const again = await deliver(member, campaignId);
      expect(again?.lines).toEqual([]);
    }

    const entries = await entriesOf(competitionId);
    expect(entries.map((e) => e.user_id).sort()).toEqual(members.map((m) => m.userId).sort());
    for (const member of members) {
      const held = await holdingsOf(member.userId);
      const entry = entries.find((e) => e.user_id === member.userId);
      expect(held).toEqual([
        {
          external_ref: `competition-entry:${competitionId}:${entry?.id}`,
          state: "ready",
          campaign_id: campaignId,
        },
      ]);
    }
    const counted = await db.execute<{ issued_units: string }>(
      sql`SELECT issued_units FROM reward.basket_line WHERE campaign_id = ${campaignId}`,
    );
    expect(Number(counted.rows[0]?.issued_units)).toBe(3);
    const audit = await db.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM competition.audit WHERE competition_id = ${competitionId} AND action = 'entered'`,
    );
    expect(Number(audit.rows[0]?.n)).toBe(3);

    // The business draws: the digest covers exactly the basket entrants, and their holdings are used.
    await db.execute(
      sql`UPDATE competition.competition SET closes_at = now() - interval '1 second' WHERE id = ${competitionId}`,
    );
    const drawn = await app.inject({
      method: "POST",
      url: `/api/${ctx.businessId}/studio/competitions/${competitionId}/draw`,
      headers: { cookie: ctx.owner.cookie, ...key() },
    });
    expect(drawn.statusCode).toBe(200);
    const result = studioCompetitionSchema.parse(drawn.json());
    expect(result.entryCount).toBe(3);
    expect(result.draw?.entriesDigest).toBe(entriesDigestOf(entries.map((e) => e.id)));
    expect(entries.map((e) => e.id)).toContain(result.winner?.entryId);
    for (const member of members) {
      const held = await holdingsOf(member.userId);
      expect(held.map((h) => h.state)).toEqual(["used"]);
    }
  });

  it("gives nothing more to a member who already entered, by any route", async () => {
    const ctx = await business();
    const competitionId = await openCompetition(ctx);
    const campaignId = await campaign(ctx);
    await putBasket(ctx, campaignId, [entryLine(competitionId)]);
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const direct = await app.inject({
      method: "POST",
      url: `/api/competitions/${competitionId}/entries`,
      headers: { cookie: member.cookie, ...key() },
    });
    expect(direct.statusCode).toBe(201);

    const plan = await deliver(member, campaignId);
    expect(plan?.lines).toEqual([]);
    expect(await entriesOf(competitionId)).toHaveLength(1);
    expect(await holdingsOf(member.userId)).toHaveLength(1);
  });

  it("makes no entry, and no holding, when the competition has closed since the basket was saved", async () => {
    const ctx = await business();
    const competitionId = await openCompetition(ctx);
    const campaignId = await campaign(ctx);
    await putBasket(ctx, campaignId, [entryLine(competitionId)]);
    await db.execute(
      sql`UPDATE competition.competition SET closes_at = now() - interval '1 second' WHERE id = ${competitionId}`,
    );
    const member = await sessionFor(app, { jurisdiction: "AU" });
    await deliver(member, campaignId);
    expect(await entriesOf(competitionId)).toHaveLength(0);
    expect(await holdingsOf(member.userId)).toHaveLength(0);
  });

  it("leaves a line saved before WP5, which names no competition, without an entry that no draw reads", async () => {
    const ctx = await business();
    const campaignId = await campaign(ctx);
    await putBasket(ctx, campaignId, [
      { ...entryLine(null), kind: "freebie", title: "Placeholder" },
    ]);
    await db.execute(
      sql`UPDATE reward.basket_line SET kind = 'competition_entry' WHERE campaign_id = ${campaignId}`,
    );
    const member = await sessionFor(app, { jurisdiction: "AU" });
    await deliver(member, campaignId);
    expect(await holdingsOf(member.userId)).toHaveLength(0);
  });
});
