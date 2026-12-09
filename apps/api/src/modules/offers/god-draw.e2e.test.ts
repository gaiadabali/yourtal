import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  competitionAuditSchema,
  memberCompetitionListSchema,
  studioCompetitionSchema,
} from "@yourtal/contracts/competition/competition";
import { commitmentOf, entriesDigestOf, winnerIndexOf } from "@yourtal/contracts/competition/draw";
import {
  memberGodDrawSchema,
  staffCompetitionListSchema,
} from "@yourtal/contracts/competition/god-draw";
import { AppModule } from "../../app.module";
import { businessAccounts } from "../business/persistence/schema/business-account.table";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";
import { sessionFor, type TestSession } from "../../shared/testing/session-for";
import { grantStaffRole, ownerPool } from "../staff/staff.test-helper";
import { WATCH_COMPLETION_HOOK, type WatchCompletionHook } from "../watch/watch-completion-hook";

/**
 * WP5-T3: GOD's own draw with GOD_DRAW on. Staff make one draw per state on the house business;
 * a member's first rewarded completion in the period enters them in their own state's draw (the
 * state from their area), once; staff draw it with the seed committed at creation, so anyone can
 * recompute the winner. It runs as the staging demo (no permit) and no prize is issued.
 * Completions go through the same WATCH_COMPLETION_HOOK the watch controller awaits.
 */
const HOUSE = randomUUID();
process.env["COMPETITIONS_STAGING_MODE"] = "true";
process.env["GOD_DRAW"] = "true";
process.env["GOD_DRAW_BUSINESS_ID"] = HOUSE;

let app: NestFastifyApplication;
let owner: Pool;
let admin: TestSession;
let ops: TestSession;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const HOUR = 60 * 60 * 1000;

beforeAll(async () => {
  // The house business, made the way onboarding makes any business (no seed in a migration).
  await db.insert(businessAccounts).values({
    id: HOUSE,
    legalName: "GOD house account Pty Ltd",
    displayName: "GOD",
    taxIdKind: "ABN",
    taxIdValue: "12345678901",
    addressState: "NSW",
    addressPostcode: "2000",
    addressCity: null,
    roles: ["advertiser"],
    region: "AU",
    currency: "AUD",
    handle: `god-house-${HOUSE.slice(0, 8)}`,
  });
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = ownerPool();
  admin = await sessionFor(app, { jurisdiction: "AU" });
  await grantStaffRole(owner, admin.userId, "ops");
  await grantStaffRole(owner, admin.userId, "admin");
  ops = await sessionFor(app, { jurisdiction: "AU" });
  await grantStaffRole(owner, ops.userId, "ops");
});

afterAll(async () => {
  await owner.end();
  await app.close();
});

const headers = (s: TestSession) => ({ cookie: s.cookie, "idempotency-key": randomUUID() });

const drawPayload = (jurisdiction: string) => ({
  title: `GOD's ${jurisdiction} draw`,
  prizeTitle: "Example prize",
  terms: "One entry per member per period, in your own state. Adults only. A demo draw.",
  opensAt: new Date(Date.now() - HOUR).toISOString(),
  closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
  jurisdiction,
});

function createDraw(by: TestSession, jurisdiction: string) {
  return app.inject({
    method: "POST",
    url: "/api/staff/competitions/god-draws",
    headers: headers(by),
    payload: drawPayload(jurisdiction),
  });
}

async function member(postcode: string | null): Promise<TestSession> {
  const session = await sessionFor(app, { jurisdiction: "AU" });
  if (postcode !== null) {
    const set = await app.inject({
      method: "PUT",
      url: "/api/me/settings/area",
      headers: { cookie: session.cookie },
      payload: { postcode },
    });
    expect(set.statusCode).toBe(200);
  }
  return session;
}

/** One granted completion, through the hook the watch controller awaits after a grant. */
async function complete(viewer: TestSession) {
  const hook = app.get<WatchCompletionHook>(WATCH_COMPLETION_HOOK, { strict: false });
  await hook.onWatchCompleted({
    userId: viewer.userId,
    campaignId: randomUUID(),
    sessionId: randomUUID(),
    completedAt: new Date(),
    region: "AU",
    format: "video",
  });
}

async function status(viewer: TestSession) {
  const res = await app.inject({
    method: "GET",
    url: "/api/competitions/god-draw",
    headers: { cookie: viewer.cookie },
  });
  expect(res.statusCode).toBe(200);
  return memberGodDrawSchema.parse(res.json());
}

const entriesOf = async (competitionId: string) =>
  (
    await db.execute<{ id: string; user_id: string }>(
      sql`SELECT id, user_id FROM competition.entry WHERE competition_id = ${competitionId}
           ORDER BY entered_at, id`,
    )
  ).rows;

describe("GOD's draw (GOD_DRAW on)", () => {
  let nswDraw = "";

  it("staff create one demo draw per state; ops may not; a second open one is refused", async () => {
    expect((await createDraw(ops, "NSW")).statusCode).toBe(403);
    const created = await createDraw(admin, "NSW");
    expect(created.statusCode).toBe(201);
    const draw = studioCompetitionSchema.parse(created.json());
    expect(draw).toMatchObject({
      promoter: "god",
      mode: "staging_simulation",
      jurisdiction: "NSW",
    });
    nswDraw = draw.competitionId;

    const again = await createDraw(admin, "NSW");
    expect(again.statusCode).toBe(409);
    expect(again.json<{ code: string }>().code).toBe("god_draw_already_open");
    expect((await createDraw(admin, "ID")).statusCode).toBe(409);

    const list = await app.inject({
      method: "GET",
      url: "/api/staff/competitions",
      headers: { cookie: ops.cookie },
    });
    const parsed = staffCompetitionListSchema.parse(list.json());
    expect(parsed.godDraw.enabled).toBe(true);
    expect(parsed.competitions.find((c) => c.competitionId === nswDraw)).toMatchObject({
      businessId: HOUSE,
      promoter: "god",
    });
  });

  it("enters an NSW member once, on their first rewarded completion", async () => {
    const nsw = await member("2000");
    expect(await status(nsw)).toMatchObject({ status: "not_entered", jurisdiction: "NSW" });
    await complete(nsw);
    await complete(nsw);
    const entries = (await entriesOf(nswDraw)).filter((e) => e.user_id === nsw.userId);
    expect(entries).toHaveLength(1);
    expect(await status(nsw)).toMatchObject({
      status: "entered",
      jurisdiction: "NSW",
      simulated: true,
      competition: { competitionId: nswDraw, promoter: "god", entered: true },
    });
    const holdings = await db.execute<{ external_ref: string }>(
      sql`SELECT external_ref FROM reward.holding WHERE user_id = ${nsw.userId} AND kind = 'competition_entry'`,
    );
    expect(holdings.rows.map((h) => h.external_ref)).toEqual([
      `competition-entry:${nswDraw}:${entries[0]?.id ?? ""}`,
    ]);
  });

  it("gives a VIC member no entry in the NSW draw", async () => {
    const vic = await member("3000");
    await complete(vic);
    expect((await entriesOf(nswDraw)).some((e) => e.user_id === vic.userId)).toBe(false);
    expect(await status(vic)).toMatchObject({ status: "no_draw", jurisdiction: "VIC" });
  });

  it("asks a member with no area to set it, and enters nobody without one", async () => {
    const none = await member(null);
    await complete(none);
    expect((await entriesOf(nswDraw)).some((e) => e.user_id === none.userId)).toBe(false);
    expect(await status(none)).toMatchObject({ status: "needs_area", competition: null });
    // A postcode across the NSW/ACT line fits no one state's draw.
    const border = await member("2620");
    await complete(border);
    expect(await status(border)).toMatchObject({ status: "area_unclear" });
  });

  it("is never listed or entered by a tap", async () => {
    const nsw = await member("2000");
    const list = await app.inject({
      method: "GET",
      url: "/api/competitions",
      headers: { cookie: nsw.cookie },
    });
    const listed = memberCompetitionListSchema.parse(list.json()).competitions;
    expect(listed.some((c) => c.competitionId === nswDraw)).toBe(false);
    const tap = await app.inject({
      method: "POST",
      url: `/api/competitions/${nswDraw}/entries`,
      headers: headers(nsw),
    });
    expect(tap.statusCode).toBe(404);
  });

  it("staff draw it after it closes; anyone can recompute the winner; no prize is issued", async () => {
    const early = await app.inject({
      method: "POST",
      url: `/api/staff/competitions/${nswDraw}/draw`,
      headers: headers(admin),
    });
    expect(early.json<{ code: string }>().code).toBe("competition_not_closed");
    await owner.query(
      `UPDATE competition.competition SET opens_at = now() - interval '2 days',
              closes_at = now() - interval '1 minute' WHERE id = $1`,
      [nswDraw],
    );
    expect(
      (
        await app.inject({
          method: "POST",
          url: `/api/staff/competitions/${nswDraw}/draw`,
          headers: headers(ops),
        })
      ).statusCode,
    ).toBe(403);
    const drawn = await app.inject({
      method: "POST",
      url: `/api/staff/competitions/${nswDraw}/draw`,
      headers: headers(admin),
    });
    expect(drawn.statusCode).toBe(200);
    const result = studioCompetitionSchema.parse(drawn.json());
    const draw = result.draw;
    if (draw === null) throw new Error("no draw recorded");

    const entries = await entriesOf(nswDraw);
    expect(commitmentOf(draw.seed)).toBe(result.seedCommitment);
    expect(draw.entriesDigest).toBe(entriesDigestOf(entries.map((e) => e.id)));
    expect(winnerIndexOf(draw.seed, nswDraw, draw.entriesDigest, entries.length)).toBe(
      draw.winnerIndex,
    );

    const audit = await app.inject({
      method: "GET",
      url: `/api/staff/competitions/${nswDraw}/audit`,
      headers: { cookie: ops.cookie },
    });
    const rows = competitionAuditSchema.parse(audit.json()).rows;
    expect(rows.map((r) => `${r.action}:${r.actorKind}`)).toEqual([
      "created:staff",
      "entered:member",
      "drawn:staff",
    ]);
    expect(rows[2]?.detail).toMatchObject({ promoter: "god", prize: "not_issued_funding_open" });

    const left = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM reward.holding
           WHERE external_ref LIKE ${`competition-entry:${nswDraw}:%`} AND state <> 'used'`,
    );
    expect(left.rows[0]?.n).toBe("0");
    const prizes = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM reward.holding WHERE external_ref = ${`competition-prize:${nswDraw}`}`,
    );
    expect(prizes.rows[0]?.n).toBe("0");

    const repeat = await app.inject({
      method: "POST",
      url: `/api/staff/competitions/${nswDraw}/draw`,
      headers: headers(admin),
    });
    expect(repeat.json<{ code: string }>().code).toBe("competition_already_drawn");
  });

  it("draws GOD's draws only: a business's competition stays the business's to draw", async () => {
    const bizOwner = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: bizOwner.userId, role: "owner" });
    const created = await app.inject({
      method: "POST",
      url: `/api/${businessId}/studio/competitions`,
      headers: headers(bizOwner),
      payload: drawPayload("NSW"),
    });
    expect(created.statusCode).toBe(201);
    const id = studioCompetitionSchema.parse(created.json()).competitionId;
    const staffDraw = await app.inject({
      method: "POST",
      url: `/api/staff/competitions/${id}/draw`,
      headers: headers(admin),
    });
    expect(staffDraw.statusCode).toBe(404);
  });
});
