import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import type { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  memberGodDrawSchema,
  staffCompetitionListSchema,
} from "@yourtal/contracts/competition/god-draw";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor, type TestSession } from "../../shared/testing/session-for";
import { grantStaffRole, ownerPool } from "../staff/staff.test-helper";
import { WATCH_COMPLETION_HOOK, type WatchCompletionHook } from "../watch/watch-completion-hook";

/** WP5-T3 with GOD_DRAW off (the default): no routes act, no entries, members see nothing. */
process.env["COMPETITIONS_STAGING_MODE"] = "true";
delete process.env["GOD_DRAW"];
delete process.env["GOD_DRAW_BUSINESS_ID"];

let app: NestFastifyApplication;
let owner: Pool;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  owner = ownerPool();
});

afterAll(async () => {
  await owner.end();
  await app.close();
});

describe("GOD's draw (GOD_DRAW off)", () => {
  it("refuses the staff actions, says off, and enters nobody", async () => {
    const admin: TestSession = await sessionFor(app, { jurisdiction: "AU" });
    await grantStaffRole(owner, admin.userId, "ops");
    await grantStaffRole(owner, admin.userId, "admin");
    const create = await app.inject({
      method: "POST",
      url: "/api/staff/competitions/god-draws",
      headers: { cookie: admin.cookie, "idempotency-key": randomUUID() },
      payload: {
        title: "GOD's NSW draw",
        prizeTitle: "Example prize",
        terms: "One entry per member per period, in your own state. Adults only.",
        opensAt: new Date(Date.now() - 60_000).toISOString(),
        closesAt: new Date(Date.now() + 86_400_000).toISOString(),
        jurisdiction: "NSW",
      },
    });
    expect(create.statusCode).toBe(404);
    expect(create.json<{ code: string }>().code).toBe("god_draw_off");

    const list = await app.inject({
      method: "GET",
      url: "/api/staff/competitions",
      headers: { cookie: admin.cookie },
    });
    expect(staffCompetitionListSchema.parse(list.json()).godDraw.enabled).toBe(false);

    const viewer = await sessionFor(app, { jurisdiction: "AU" });
    await app.inject({
      method: "PUT",
      url: "/api/me/settings/area",
      headers: { cookie: viewer.cookie },
      payload: { postcode: "2000" },
    });
    await app.get<WatchCompletionHook>(WATCH_COMPLETION_HOOK, { strict: false }).onWatchCompleted({
      userId: viewer.userId,
      campaignId: randomUUID(),
      sessionId: randomUUID(),
      completedAt: new Date(),
      region: "AU",
      format: "video",
    });
    const entries = await db.execute<{ n: string }>(
      sql`SELECT count(*)::text AS n FROM competition.entry WHERE user_id = ${viewer.userId}`,
    );
    expect(entries.rows[0]?.n).toBe("0");

    const status = await app.inject({
      method: "GET",
      url: "/api/competitions/god-draw",
      headers: { cookie: viewer.cookie },
    });
    expect(memberGodDrawSchema.parse(status.json())).toEqual({
      status: "off",
      jurisdiction: null,
      competition: null,
      simulated: false,
    });
  });
});
