import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { MyProfile } from "@yourtal/contracts/profile/api";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";
import { sessionFor } from "../../shared/testing/session-for";
import type { TestSession } from "../../shared/testing/session-for";
import { bootPartnerApp, partnerKit } from "../partners/testing/partner-e2e-kit";

/**
 * Profile levels and every-channel participation (owner 2026-12-07) over the
 * real HTTP stack, Postgres, Cerbos and the fake-mode ledger: the level
 * switches and their GOD gate, the signed FTR intake with its duplicate and
 * erase, a print-code campaign from batch to export to redeem to a paid,
 * uplifted session. Runs in CI's Integration job and on server-f.
 */
const owner: AppDb = createAppDb(process.env["DATABASE_OWNER_URL"] ?? "");
let app: NestFastifyApplication;

const FTR_SECRET = `test-only-ftr-secret-${randomUUID()}`;
const originalFtrSecret = process.env["FTR_PARTNER_SECRET"];
const originalTeens = process.env["TEEN_ACCOUNTS"];

const DURATION = 30;
const REWARD = 100;
const allocationId = randomUUID();
const onlineCampaign = randomUUID();
const codeCampaign = randomUUID();
const campaignIds = [onlineCampaign, codeCampaign];
let businessId: string;
let businessCookie: string;

async function seedCampaign(id: string, channel: string): Promise<void> {
  await owner.execute(sql`
    INSERT INTO campaign.campaigns
      (id, kind, title, merchant_id, merchant_name, synopsis, duration_seconds,
       estimated_data_mb, reward_points, question_count, scoring_rule,
       lifecycle_state, published_at, business_id, region, audience, content_category,
       poster_url, teaser_url, hls_url, aspect, estimated_bytes,
       starts_at, ends_at, open_viewing, teaser_start_seconds, participation_channel)
    VALUES
      (${id}, 'quick', 'levels fixture', ${randomUUID()}, 'levels merchant',
       'fixture', ${DURATION}, 5, ${REWARD}, 0, 'base_only',
       'live', now(), ${businessId}::uuid, 'AU', 'adult', 'entertainment',
       'https://example.test/poster.jpg', 'https://example.test/teaser.m3u8',
       'https://example.test/hls.m3u8', '16:9', 1000000,
       now() - interval '1 hour', now() + interval '30 days', false, 0, ${channel})
  `);
  await owner.execute(sql`
    INSERT INTO campaign.terms_version
      (campaign_id, version, reward_points, question_count, scoring_rule, duration_seconds, accuracy_bonus_points, effective_from)
    VALUES (${id}, 1, ${REWARD}, 0, 'base_only', ${DURATION}, 0, now())
  `);
  await owner.execute(sql`
    INSERT INTO campaign.video_source (campaign_id, kind, manifest_url)
    VALUES (${id}, 'hls', 'https://example.test/hls.m3u8')
  `);
  await owner.execute(sql`
    INSERT INTO campaign.reward_config
      (campaign_id, allocation_id, funder_type, max_points_for_campaign,
       reward_points_per_completion, accuracy_bonus_points, daily_cap_points)
    VALUES (${id}, ${allocationId}, 'partner', ${100 * REWARD}, ${REWARD}, 0, null)
  `);
}

beforeAll(async () => {
  process.env["FTR_PARTNER_SECRET"] = FTR_SECRET;
  process.env["TEEN_ACCOUNTS"] = "true";
  app = await bootPartnerApp();
  const business = await sessionFor(app, { jurisdiction: "AU" });
  businessCookie = business.cookie;
  businessId = await seedBusinessMembership(owner, { userId: business.userId, role: "owner" });
  await owner.execute(sql`
    INSERT INTO platform.ledger_fake_allocation (id, business_id, region, funder_type, currency, total_points, remaining_points)
    VALUES (${allocationId}, ${businessId}, 'AU', 'partner', 'AUD', 1000000, 1000000)
  `);
  await seedCampaign(onlineCampaign, "online");
  await seedCampaign(codeCampaign, "print_code");
});

afterAll(async () => {
  await app.close();
  await owner.execute(
    sql`DELETE FROM campaign.participation_redemption WHERE campaign_id IN ${campaignIds}`,
  );
  await owner.execute(
    sql`DELETE FROM campaign.participation_code WHERE campaign_id IN ${campaignIds}`,
  );
  await owner.execute(
    sql`DELETE FROM campaign.participation_code_batch WHERE campaign_id IN ${campaignIds}`,
  );
  await owner.execute(
    sql`DELETE FROM platform.ledger_fake_hold WHERE allocation_id = ${allocationId}`,
  );
  await owner.execute(
    sql`DELETE FROM platform.ledger_fake_grant WHERE campaign_id IN ${campaignIds}`,
  );
  await owner.execute(sql`DELETE FROM watch.quiz_attempt WHERE campaign_id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM watch.coverage WHERE session_id IN
    (SELECT id FROM watch.session WHERE campaign_id IN ${campaignIds})`);
  await owner.execute(sql`DELETE FROM watch.session WHERE campaign_id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM campaign.reward_config WHERE campaign_id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM campaign.terms_version WHERE campaign_id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM campaign.video_source WHERE campaign_id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM campaign.campaigns WHERE id IN ${campaignIds}`);
  await owner.execute(sql`DELETE FROM platform.ledger_fake_allocation WHERE id = ${allocationId}`);
  if (originalFtrSecret === undefined) delete process.env["FTR_PARTNER_SECRET"];
  else process.env["FTR_PARTNER_SECRET"] = originalFtrSecret;
  if (originalTeens === undefined) delete process.env["TEEN_ACCOUNTS"];
  else process.env["TEEN_ACCOUNTS"] = originalTeens;
});

const put = (session: Pick<TestSession, "cookie">, url: string, payload: Record<string, unknown>) =>
  app.inject({ method: "PUT", url, headers: { cookie: session.cookie }, payload });

async function profile(session: Pick<TestSession, "cookie">): Promise<MyProfile> {
  const response = await app.inject({
    method: "GET",
    url: "/api/me/profile",
    headers: { cookie: session.cookie },
  });
  expect(response.statusCode, response.body).toBe(200);
  return response.json<MyProfile>();
}

/** An adult at level 2: an interest declared, the work source on, an occupation set. */
async function levelTwo(session: TestSession): Promise<void> {
  expect((await put(session, "/api/me/interests", { nodeIds: ["coffee"] })).statusCode).toBe(200);
  const on = await put(session, "/api/me/profile/sources/occupation", { enabled: true });
  expect(on.statusCode, on.body).toBe(200);
  const set = await put(session, "/api/me/profile/occupation", { occupation: "professionals" });
  expect(set.statusCode, set.body).toBe(200);
}

describe("profile levels", () => {
  it("raises an adult to level 2 with the seeded +10% uplift, and off erases the source", async () => {
    const member = await sessionFor(app);
    expect(await profile(member)).toMatchObject({
      eligible: true,
      level: 1,
      upliftBps: 0,
      inGod: true,
    });
    await levelTwo(member);
    const raised = await profile(member);
    expect(raised).toMatchObject({ level: 2, upliftBps: 1000 });
    expect(raised.levelUpliftBps).toEqual({ "2": 1000, "3": 2000, "4": 3000 });

    const off = await put(member, "/api/me/profile/sources/occupation", { enabled: false });
    expect(off.statusCode, off.body).toBe(200);
    expect(off.json<MyProfile>()).toMatchObject({ level: 1, upliftBps: 0 });
    const rows = await owner.execute<{ n: string }>(
      sql`SELECT count(*) AS n FROM identity.profile_attribute WHERE user_id = ${member.userId}`,
    );
    expect(Number(rows.rows[0]?.n)).toBe(0);
  });

  it("needs GOD before a source turns on", async () => {
    const member = await sessionFor(app);
    await owner.execute(sql`SELECT identity.forget_god_group_status(${member.userId})`);
    const refused = await put(member, "/api/me/profile/sources/occupation", { enabled: true });
    expect(refused.statusCode).toBe(409);
    expect(refused.json<{ code: string }>().code).toBe("god_consent_required");
  });

  it("never profiles a teen", async () => {
    const teen = await sessionFor(app, {
      dateOfBirth: `${String(new Date().getFullYear() - 15)}-01-01`,
      guardianEmail: `guardian+${randomUUID()}@example.test`,
    });
    expect(await profile(teen)).toMatchObject({ eligible: false, level: 1, sources: [] });
    const refused = await put(teen, "/api/me/profile/sources/occupation", { enabled: true });
    expect(refused.statusCode).toBe(403);
  });

  it("refuses profile purposes on the generic consents route", async () => {
    const member = await sessionFor(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/me/consents",
      headers: { cookie: member.cookie },
      payload: { purpose: "profile_occupation", state: "granted", source: "settings_toggle" },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("the signed FTR profile intake", () => {
  const ftr = { partnerId: "ftr", secret: FTR_SECRET };

  it("stores only with consent, answers a resend as a duplicate, and DSAR erases it", async () => {
    const kit = partnerKit(app, owner);
    const { session, linkId } = await kit.linkedAdult(ftr);
    const body = (intakeRef: string) => ({
      linkId,
      intakeRef,
      kind: "occupation",
      codes: ["managers"],
    });

    const early = await kit.partnerPost(ftr, "profile/attributes", body(randomUUID()));
    expect(early.statusCode, early.body).toBe(200);
    expect(early.json()).toMatchObject({ outcome: "consent_required", codeCount: 0 });

    await put(session, "/api/me/profile/sources/occupation", { enabled: true });
    const ref = randomUUID();
    const stored = await kit.partnerPost(ftr, "profile/attributes", body(ref));
    expect(stored.json()).toMatchObject({ outcome: "stored", codeCount: 1, duplicate: false });
    const again = await kit.partnerPost(ftr, "profile/attributes", body(ref));
    expect(again.json()).toMatchObject({ outcome: "stored", duplicate: true });

    const occupation = (await profile(session)).sources.find((s) => s.source === "occupation");
    expect(occupation).toMatchObject({ enabled: true, codes: ["managers"], from: ["ftr"] });

    const wrong = await kit.partnerPost(ftr, "profile/attributes", {
      ...body(randomUUID()),
      kind: "spend_category",
      codes: ["groceries"],
    });
    expect(wrong.statusCode).toBe(400);
    const unsigned = await kit.partnerPost(ftr, "profile/attributes", body(randomUUID()), "nope");
    expect(unsigned.statusCode).toBe(401);

    const deleted = await app.inject({
      method: "DELETE",
      url: "/api/me",
      headers: { cookie: session.cookie, "idempotency-key": randomUUID() },
    });
    expect(deleted.statusCode, deleted.body).toBe(200);
    const left = await owner.execute<{ n: string }>(sql`
      SELECT (SELECT count(*) FROM identity.profile_attribute WHERE user_id = ${session.userId})
           + (SELECT count(*) FROM identity.profile_intake WHERE user_id = ${session.userId}) AS n`);
    expect(Number(left.rows[0]?.n)).toBe(0);
  });
});

describe("the audience estimate", () => {
  it("hides a reach under the privacy floor", async () => {
    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/audience-estimate?occupations=home_duties&spend=pets`,
      headers: { cookie: businessCookie },
    });
    expect(response.statusCode, response.body).toBe(200);
    expect(response.json()).toMatchObject({ reach: null, belowFloor: true, floor: 10 });
  });
});

describe("a print-code campaign", () => {
  const studioUrl = (path: string) => `/api/${businessId}/studio/campaigns/${codeCampaign}${path}`;

  async function redeem(session: Pick<TestSession, "cookie">, code: string) {
    return app.inject({
      method: "POST",
      url: "/api/participation/redeem",
      headers: { cookie: session.cookie, "idempotency-key": randomUUID() },
      payload: { code },
    });
  }

  async function start(session: Pick<TestSession, "cookie">, campaignId: string) {
    return app.inject({
      method: "POST",
      url: "/api/watch/sessions",
      headers: { cookie: session.cookie, "idempotency-key": randomUUID() },
      payload: { campaignId },
    });
  }

  async function complete(cookie: string, sessionId: string) {
    await owner.execute(
      sql`UPDATE watch.session SET started_at = now() - make_interval(secs => ${DURATION + 5}) WHERE id = ${sessionId}`,
    );
    return app.inject({
      method: "POST",
      url: `/api/watch/sessions/${sessionId}/complete`,
      headers: { cookie, "idempotency-key": randomUUID() },
    });
  }

  it("makes codes, exports them once, and a code opens the campaign for one member", async () => {
    const made = await app.inject({
      method: "POST",
      url: studioUrl("/participation-codes"),
      headers: { cookie: businessCookie, "idempotency-key": randomUUID() },
      payload: { kind: "one_use", channel: "print_code", count: 2, label: "flyer" },
    });
    expect(made.statusCode, made.body).toBe(201);
    const batchId = made.json<{ id: string }>().id;

    const csv = await app.inject({
      method: "POST",
      url: studioUrl(`/participation-codes/${batchId}/export`),
      headers: { cookie: businessCookie },
    });
    expect(csv.statusCode, csv.body).toBe(200);
    const lines = csv.body.trim().split("\n");
    expect(lines[0]).toBe("code,channel,kind,label");
    expect(lines).toHaveLength(3);
    const code = lines[1]?.split(",")[0] ?? "";
    const again = await app.inject({
      method: "POST",
      url: studioUrl(`/participation-codes/${batchId}/export`),
      headers: { cookie: businessCookie },
    });
    expect(again.statusCode).toBe(409);

    const member = await sessionFor(app);
    const other = await sessionFor(app);
    expect((await start(member, codeCampaign)).statusCode).toBe(403);
    expect((await redeem(member, "ZZZZZZZZZZ")).statusCode).toBe(404);

    const redeemed = await redeem(member, code.toLowerCase());
    expect(redeemed.statusCode, redeemed.body).toBe(200);
    expect(redeemed.json()).toMatchObject({ state: "verified", channel: "print_code" });
    const taken = await redeem(other, code);
    expect(taken.statusCode).toBe(409);
    expect(taken.json<{ code: string }>().code).toBe("code_used");

    const started = await start(member, codeCampaign);
    expect(started.statusCode, started.body).toBe(201);
    const sessionId = started.json<{ session: { id: string } }>().session.id;
    const done = await complete(member.cookie, sessionId);
    expect(done.statusCode, done.body).toBe(201);
    expect(done.json()).toMatchObject({ granted: true });

    const state = await owner.execute<{ state: string; channel: string }>(sql`
      SELECT r.state, s.channel FROM campaign.participation_redemption r
        JOIN watch.session s ON s.id = r.session_id WHERE s.id = ${sessionId}`);
    expect(state.rows[0]).toEqual({ state: "completed", channel: "print_code" });

    const feed = await app.inject({
      method: "GET",
      url: "/api/feed",
      headers: { cookie: other.cookie },
    });
    const ids = feed.json<{ items: { campaignId: string }[] }>().items.map((i) => i.campaignId);
    expect(ids).not.toContain(codeCampaign);
  });

  it("pays a level-2 member the +10% uplift, frozen on the session", async () => {
    const member = await sessionFor(app);
    await levelTwo(member);
    const started = await start(member, onlineCampaign);
    expect(started.statusCode, started.body).toBe(201);
    const sessionId = started.json<{ session: { id: string } }>().session.id;
    await owner.execute(sql`
      INSERT INTO watch.coverage (session_id, from_second, to_second) VALUES (${sessionId}, 0, ${DURATION})`);
    const done = await complete(member.cookie, sessionId);
    expect(done.statusCode, done.body).toBe(201);
    const grant = await owner.execute<{ points: string; uplift_bps: number }>(sql`
      SELECT g.points, s.uplift_bps FROM platform.ledger_fake_grant g
        JOIN watch.session s ON s.campaign_id = g.campaign_id AND s.user_id = g.user_id
       WHERE s.id = ${sessionId}`);
    expect(Number(grant.rows[0]?.points)).toBe(REWARD + REWARD / 10);
    expect(grant.rows[0]?.uplift_bps).toBe(1000);
  });
});
