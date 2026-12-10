import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../../app.module";
import { createAppDb } from "../../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../../shared/testing/seed-business-membership";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { businessMembers } from "../../business/persistence/schema/business-member.table";
import { PARTNER_OUTLETS } from "../reward.tokens";

/** WP2-T2: Studio's partner outlets over HTTP and Postgres, with PARTNER_OUTLETS on and off. */
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "");

async function boot(enabled: boolean): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PARTNER_OUTLETS)
    .useValue(enabled)
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

async function shop(app: NestFastifyApplication, region: "AU" | "ID" = "AU") {
  const owner = await sessionFor(app, { jurisdiction: region });
  const businessId = await seedBusinessMembership(db, {
    userId: owner.userId,
    role: "owner",
    region,
  });
  return { owner, businessId };
}

async function addMember(
  app: NestFastifyApplication,
  businessId: string,
  invitedBy: TestSession,
  role: "admin" | "marketer",
): Promise<TestSession> {
  const member = await sessionFor(app, { jurisdiction: "AU" });
  await db.insert(businessMembers).values({
    businessId,
    userId: member.userId,
    role,
    invitedByUserId: invitedBy.userId,
    joinedAt: new Date(),
  });
  return member;
}

const NEW_OUTLET = { name: "Corner kiosk", district: "2000", upliftBps: 5_000, active: true };

describe("studio outlets with PARTNER_OUTLETS on", () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await boot(true);
  });
  afterAll(async () => {
    await app.close();
  });

  it("lets an owner create and change an outlet, and an admin too, and a new active outlet reaches members", async () => {
    const biz = await shop(app);
    const url = `/api/${biz.businessId}/studio/outlets`;
    const empty = await app.inject({ method: "GET", url, headers: { cookie: biz.owner.cookie } });
    expect(empty.statusCode).toBe(200);
    expect(empty.json()).toEqual({ available: true, outlets: [] });

    const name = `Corner kiosk ${randomUUID().slice(0, 8)}`;
    const created = await app.inject({
      method: "POST",
      url,
      headers: { cookie: biz.owner.cookie },
      payload: { ...NEW_OUTLET, name },
    });
    expect(created.statusCode, created.body).toBe(201);
    const outlet = created.json<{ outletId: string; upliftBps: number; active: boolean }>();
    expect(outlet).toMatchObject({ name, district: "2000", upliftBps: 5_000, active: true });
    expect(created.body).not.toContain("upliftBudget");

    // Region and currency come from the business, not the body.
    const stored = await db.execute<{ region: string; currency: string }>(
      sql`SELECT region, currency FROM reward.partner_outlet WHERE id = ${outlet.outletId}`,
    );
    expect(stored.rows[0]).toEqual({ region: "AU", currency: "AUD" });

    const member = await sessionFor(app, { jurisdiction: "AU" });
    const memberList = async () =>
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/outlets",
          headers: { cookie: member.cookie },
        })
      ).json<{ outlets: { outletId: string; name: string }[] }>().outlets;
    expect((await memberList()).map((o) => o.outletId)).toContain(outlet.outletId);

    const admin = await addMember(app, biz.businessId, biz.owner, "admin");
    const patched = await app.inject({
      method: "PATCH",
      url: `${url}/${outlet.outletId}`,
      headers: { cookie: admin.cookie },
      payload: { upliftBps: 10_000, active: false },
    });
    expect(patched.statusCode, patched.body).toBe(200);
    expect(patched.json()).toMatchObject({ name, upliftBps: 10_000, active: false });
    expect((await memberList()).map((o) => o.outletId)).not.toContain(outlet.outletId);

    const listed = await app.inject({ method: "GET", url, headers: { cookie: admin.cookie } });
    expect(listed.json<{ outlets: unknown[] }>().outlets).toHaveLength(1);
  });

  it("refuses another business, a marketer, and a signed-out caller", async () => {
    const biz = await shop(app);
    const rival = await shop(app);
    const marketer = await addMember(app, biz.businessId, biz.owner, "marketer");
    const url = `/api/${biz.businessId}/studio/outlets`;
    const made = await app.inject({
      method: "POST",
      url,
      headers: { cookie: biz.owner.cookie },
      payload: NEW_OUTLET,
    });
    const outletId = made.json<{ outletId: string }>().outletId;

    for (const cookie of [rival.owner.cookie, marketer.cookie]) {
      const read = await app.inject({ method: "GET", url, headers: { cookie } });
      expect(read.statusCode).toBe(403);
      const write = await app.inject({
        method: "POST",
        url,
        headers: { cookie },
        payload: { ...NEW_OUTLET, name: "Sneaky" },
      });
      expect(write.statusCode).toBe(403);
      const edit = await app.inject({
        method: "PATCH",
        url: `${url}/${outletId}`,
        headers: { cookie },
        payload: { active: false },
      });
      expect(edit.statusCode).toBe(403);
    }
    expect((await app.inject({ method: "GET", url })).statusCode).toBe(401);
  });

  it("refuses an uplift above 10000, a bad name and a district outside the list", async () => {
    const biz = await shop(app);
    const url = `/api/${biz.businessId}/studio/outlets`;
    const post = (payload: Record<string, unknown>) =>
      app.inject({
        method: "POST",
        url,
        headers: { cookie: biz.owner.cookie },
        payload: { ...NEW_OUTLET, ...payload },
      });
    expect((await post({ upliftBps: 10_001 })).statusCode).toBe(400);
    expect((await post({ upliftBps: -1 })).statusCode).toBe(400);
    expect((await post({ upliftBps: 12.5 })).statusCode).toBe(400);
    expect((await post({ name: "   " })).statusCode).toBe(400);
    expect((await post({ name: "x".repeat(81) })).statusCode).toBe(400);
    expect((await post({ district: "Sydney" })).statusCode).toBe(400);
    const unknown = await post({ district: "0001" });
    expect(unknown.statusCode).toBe(400);
    expect(unknown.json()).toMatchObject({ code: "invalid_district" });

    const ok = await post({ upliftBps: 10_000 });
    expect(ok.statusCode).toBe(201);
    const patch = await app.inject({
      method: "PATCH",
      url: `${url}/${ok.json<{ outletId: string }>().outletId}`,
      headers: { cookie: biz.owner.cookie },
      payload: { upliftBps: 10_001 },
    });
    expect(patch.statusCode).toBe(400);
  });

  it("answers 409 name_taken for a duplicate name, on create and on rename, and 404 for another business's outlet", async () => {
    const biz = await shop(app);
    const other = await shop(app);
    const url = `/api/${biz.businessId}/studio/outlets`;
    const post = (business: typeof biz, name: string) =>
      app.inject({
        method: "POST",
        url: `/api/${business.businessId}/studio/outlets`,
        headers: { cookie: business.owner.cookie },
        payload: { ...NEW_OUTLET, name },
      });
    const first = await post(biz, "Harbour stand");
    const second = await post(biz, "Market stall");
    expect(first.statusCode).toBe(201);
    expect(second.statusCode).toBe(201);
    const dup = await post(biz, "Harbour stand");
    expect(dup.statusCode).toBe(409);
    expect(dup.json()).toMatchObject({ code: "name_taken" });

    const rename = await app.inject({
      method: "PATCH",
      url: `${url}/${second.json<{ outletId: string }>().outletId}`,
      headers: { cookie: biz.owner.cookie },
      payload: { name: "Harbour stand" },
    });
    expect(rename.statusCode).toBe(409);
    expect(rename.json()).toMatchObject({ code: "name_taken" });

    // The same name at another business is fine.
    expect((await post(other, "Harbour stand")).statusCode).toBe(201);

    // Another business's outlet is not found through my tenant.
    const foreign = await app.inject({
      method: "PATCH",
      url: `${url}/${(await post(other, "Other stall")).json<{ outletId: string }>().outletId}`,
      headers: { cookie: biz.owner.cookie },
      payload: { active: false },
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toMatchObject({ code: "outlet_not_found" });
  });

  it("refuses an Indonesian business", async () => {
    const biz = await shop(app, "ID");
    const url = `/api/${biz.businessId}/studio/outlets`;
    for (const res of [
      await app.inject({ method: "GET", url, headers: { cookie: biz.owner.cookie } }),
      await app.inject({
        method: "POST",
        url,
        headers: { cookie: biz.owner.cookie },
        payload: NEW_OUTLET,
      }),
    ]) {
      expect(res.statusCode, res.body).toBe(409);
      expect(res.json()).toMatchObject({ code: "region_not_supported" });
    }
  });
});

describe("studio outlets with PARTNER_OUTLETS off", () => {
  let app: NestFastifyApplication;
  beforeAll(async () => {
    app = await boot(false);
  });
  afterAll(async () => {
    await app.close();
  });

  it("empties the list, refuses writes with feature_off, and leaves the member list alone", async () => {
    const biz = await shop(app);
    const url = `/api/${biz.businessId}/studio/outlets`;
    const list = await app.inject({ method: "GET", url, headers: { cookie: biz.owner.cookie } });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toEqual({ available: false, outlets: [] });

    const post = await app.inject({
      method: "POST",
      url,
      headers: { cookie: biz.owner.cookie },
      payload: NEW_OUTLET,
    });
    expect(post.statusCode).toBe(409);
    expect(post.json()).toMatchObject({ code: "feature_off" });
    const patch = await app.inject({
      method: "PATCH",
      url: `${url}/${randomUUID()}`,
      headers: { cookie: biz.owner.cookie },
      payload: { active: false },
    });
    expect(patch.statusCode).toBe(409);
    expect(patch.json()).toMatchObject({ code: "feature_off" });

    // The member's list is the plain active outlets, flag or not.
    await db.execute(sql`
      INSERT INTO reward.partner_outlet (region, business_id, name, district, uplift_bps, currency)
      VALUES ('AU', ${biz.businessId}, 'Seeded outlet', '2000', 5000, 'AUD')`);
    const member = await sessionFor(app, { jurisdiction: "AU" });
    const seen = await app.inject({
      method: "GET",
      url: "/api/wallet/outlets",
      headers: { cookie: member.cookie },
    });
    expect(seen.statusCode).toBe(200);
    expect(seen.json<{ outlets: { name: string }[] }>().outlets.map((o) => o.name)).toContain(
      "Seeded outlet",
    );
  });
});
