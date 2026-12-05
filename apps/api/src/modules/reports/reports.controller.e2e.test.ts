import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { sessionFor } from "../../shared/testing/session-for";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";

/**
 * 7.6.b's Check, over the real HTTP stack: the numbers match the database
 * for one seeded campaign, and a group below the floor shows as suppressed.
 * Real Cerbos (the pre-existing `report` policy), real Postgres, real
 * session. 7.3 (campaign authoring) is a separate, concurrently-built
 * stream and this suite does not need it: it writes a campaign row
 * directly, the same way `drizzle-campaign-report.repository.test.ts` does,
 * because Reports only ever READS this table.
 */
let app: NestFastifyApplication;
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
const TERMS_VERSION = 1;

beforeAll(async () => {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
});

afterAll(async () => {
  await app.close();
});

async function seedCampaign(
  businessId: string,
  audience: "all_ages" | "teen" = "all_ages",
): Promise<string> {
  const campaignId = randomUUID();
  await db.execute(sql`
    INSERT INTO campaign.campaigns
      (id, kind, title, merchant_id, merchant_name, synopsis, duration_seconds,
       estimated_data_mb, reward_points, question_count, scoring_rule, lifecycle_state,
       published_at, business_id, region, audience, content_category, poster_url,
       teaser_url, hls_url, aspect, estimated_bytes, starts_at, ends_at, open_viewing,
       teaser_start_seconds)
    VALUES
      (${campaignId}, 'long_form', 'Reports e2e Campaign', ${businessId}, 'Reports e2e Merchant',
       'Exercises 7.6.b end to end.', 30, 10, 100, 1, 'base_only', 'live',
       now(), ${businessId}, 'AU', ${audience}, 'food-and-drink',
       'https://cdn.example.com/poster.jpg', 'https://cdn.example.com/teaser.mp4',
       'https://cdn.example.com/manifest.m3u8', '9:16', 1000000, now(), now() + interval '30 days',
       false, 0)
  `);
  await db.execute(sql`
    INSERT INTO campaign.terms_version
      (campaign_id, version, reward_points, question_count, scoring_rule, duration_seconds,
       accuracy_bonus_points, effective_from)
    VALUES (${campaignId}, ${TERMS_VERSION}, 100, 1, 'base_only', 30, 0, now())
  `);
  return campaignId;
}

async function insertSessions(
  campaignId: string,
  count: number,
  completedCount: number,
): Promise<void> {
  for (let index = 0; index < count; index += 1) {
    const completed = index < completedCount;
    await db.execute(sql`
      INSERT INTO watch.session
        (id, user_id, campaign_id, terms_version, state, started_at, last_progress_at,
         completed_at, non_earning, non_earning_reason, hold_id, questions_asked,
         questions_correct, granted)
      VALUES
        (${randomUUID()}, ${randomUUID()}, ${campaignId}, ${TERMS_VERSION},
         ${completed ? "completed" : "active"}, now() - interval '30 seconds', now(),
         ${completed ? sql`now()` : null}, false, null, null, 1, 1, ${completed})
    `);
  }
}

describe("GET /api/:tenantId/studio/reports/campaigns/:campaignId", () => {
  it("matches the database for a seeded campaign with enough views", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId);
    await insertSessions(campaignId, 12, 8);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      suppressed: boolean;
      rewardedViews: number;
      completions: number;
      completionRate: number;
    }>();
    expect(body.suppressed).toBe(false);
    expect(body.rewardedViews).toBe(12);
    expect(body.completions).toBe(8);
    expect(body.completionRate).toBeCloseTo(8 / 12);
  });

  it("shows a group below the F12 cohort floor as suppressed", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId);
    await insertSessions(campaignId, 3, 1);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ suppressed: boolean; floor?: number }>();
    expect(body.suppressed).toBe(true);
    expect(body.floor).toBe(10);
  });

  it("12.3.c: suppresses a teen-audience campaign's report at 19 viewers, one below the F12 teen floor", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId, "teen");
    await insertSessions(campaignId, 19, 10);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ suppressed: boolean; floor?: number }>();
    expect(body.suppressed).toBe(true);
    expect(body.floor).toBe(20);

    // The real row count behind the suppression, proven against Postgres
    // directly -- the API's 19 is not a fabrication.
    const rows = await db.execute<{ count: string }>(
      sql`SELECT count(*) FROM watch.session WHERE campaign_id = ${campaignId}`,
    );
    expect(Number(rows.rows[0]?.count)).toBe(19);
  });

  it("12.3.c: shows a teen-audience campaign's report at exactly 20 viewers, the F12 teen floor itself", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId, "teen");
    await insertSessions(campaignId, 20, 10);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{ suppressed: boolean; rewardedViews?: number }>();
    expect(body.suppressed).toBe(false);
    expect(body.rewardedViews).toBe(20);
  });

  it("404s for a campaign belonging to another business", async () => {
    const owner = await sessionFor(app, { jurisdiction: "AU" });
    const ownerBusinessId = await seedBusinessMembership(db, {
      userId: owner.userId,
      role: "owner",
    });
    const otherCampaignId = await seedCampaign(randomUUID());

    const response = await app.inject({
      method: "GET",
      url: `/api/${ownerBusinessId}/studio/reports/campaigns/${otherCampaignId}`,
      headers: { cookie: owner.cookie },
    });
    expect(response.statusCode).toBe(404);
  });
});

/** One person: a scored first attempt, then retries (each a [correct, asked] pair). */
async function seedPerson(
  campaignId: string,
  first: [number, number],
  retries: [number, number][] = [],
): Promise<string> {
  const sessionId = randomUUID();
  const userId = randomUUID();
  await db.execute(sql`
    INSERT INTO watch.session
      (id, user_id, campaign_id, terms_version, state, started_at, last_progress_at,
       completed_at, non_earning, non_earning_reason, hold_id, questions_asked,
       questions_correct, granted)
    VALUES
      (${sessionId}, ${userId}, ${campaignId}, ${TERMS_VERSION}, 'completed',
       now() - interval '30 seconds', now(), now(), false, null, null, ${first[1]}, ${first[0]}, true)
  `);
  const attempts = [first, ...retries];
  for (const [index, [correct, asked]] of attempts.entries()) {
    await db.execute(sql`
      INSERT INTO watch.quiz_attempt
        (id, session_id, user_id, campaign_id, terms_version, attempt_no, kind, asked, correct,
         submitted_at, expires_at)
      VALUES
        (${randomUUID()}, ${sessionId}, ${userId}, ${campaignId}, ${TERMS_VERSION}, ${index + 1},
         ${index === 0 ? "in_content" : "retry"}, ${asked}, ${correct}, now(),
         ${index === 0 ? null : sql`now() + interval '1 hour'`})
    `);
  }
  return userId;
}

describe("retry-aware report numbers", () => {
  it("reports first-try and best-try accuracy, attempts and the per-position funnel", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId);
    // 20 people: 10 got 3/5 first and retried to 5/5, 10 got 5/5 first.
    for (let i = 0; i < 10; i += 1) await seedPerson(campaignId, [3, 5], [[5, 5]]);
    for (let i = 0; i < 10; i += 1) await seedPerson(campaignId, [5, 5]);
    await db.execute(sql`
      INSERT INTO campaign.question_position_stat
        (campaign_id, position, reached, attempted, correct, timed_out, latency_ms_sum)
      VALUES (${campaignId}, 0, 20, 20, 15, 0, 80000),
             (${campaignId}, 1, 18, 14, 9, 4, 70000),
             (${campaignId}, 2, 4, 4, 2, 0, 8000)
    `);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      firstAttemptAccuracy: number;
      bestAttemptAccuracy: number;
      attemptsPerPerson: number;
      retriedShare: number;
      questionFunnel: { position: number; reached: number | null; attempted: number | null }[];
    }>();
    expect(body.firstAttemptAccuracy).toBeCloseTo(80 / 100);
    expect(body.bestAttemptAccuracy).toBe(1);
    expect(body.attemptsPerPerson).toBe(1.5);
    expect(body.retriedShare).toBe(0.5);
    // Position 2 is under the floor, so the next-smallest row (position 1) goes too: the
    // contract's complementary rule, as quiz-metrics.test.ts pins it.
    expect(body.questionFunnel.map((row) => row.reached)).toStrictEqual([20, null, null]);
    expect(body.questionFunnel.map((row) => row.attempted)).toStrictEqual([20, null, null]);
    // No person-level field anywhere in the payload.
    expect(JSON.stringify(body)).not.toMatch(/user_?id/i);
  });

  it("hides the retry numbers when only a few people retried, and uses 20 for teens", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId, "teen");
    for (let i = 0; i < 3; i += 1) await seedPerson(campaignId, [2, 5], [[4, 5]]);
    for (let i = 0; i < 17; i += 1) await seedPerson(campaignId, [4, 5]);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/campaigns/${campaignId}`,
      headers: { cookie: session.cookie },
    });
    const body = response.json<{
      suppressed: boolean;
      firstAttemptAccuracy: number | null;
      bestAttemptAccuracy: number | null;
      retriedShare: number | null;
    }>();
    expect(body.suppressed).toBe(false);
    expect(body.firstAttemptAccuracy).not.toBeNull();
    expect(body.bestAttemptAccuracy).toBeNull();
    expect(body.retriedShare).toBeNull();
  });
});

describe("GET /api/:tenantId/studio/reports/brand", () => {
  it("rolls up only this business's campaigns that clear their floor", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const big = await seedCampaign(businessId);
    const small = await seedCampaign(businessId);
    const teen = await seedCampaign(businessId, "teen");
    const other = await seedCampaign(randomUUID());
    for (let i = 0; i < 12; i += 1) await seedPerson(big, [4, 5]);
    for (let i = 0; i < 4; i += 1) await seedPerson(small, [0, 5]);
    for (let i = 0; i < 19; i += 1) await seedPerson(teen, [0, 5]);
    for (let i = 0; i < 30; i += 1) await seedPerson(other, [0, 5]);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/brand`,
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<{
      suppressed: boolean;
      campaigns: number;
      participants: number;
      firstAttemptAccuracy: number;
    }>();
    expect(body.suppressed).toBe(false);
    expect(body.campaigns).toBe(1);
    expect(body.participants).toBe(12);
    expect(body.firstAttemptAccuracy).toBeCloseTo(0.8);
    // No person-level field; attemptsPerPerson is an average over the roll-up, not a person.
    const keys = Object.keys(body).filter((key) => key !== "attemptsPerPerson");
    expect(keys.some((key) => /user|person/i.test(key))).toBe(false);
  });

  it("is suppressed when nothing clears its floor", async () => {
    const session = await sessionFor(app, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId);
    for (let i = 0; i < 9; i += 1) await seedPerson(campaignId, [4, 5]);

    const response = await app.inject({
      method: "GET",
      url: `/api/${businessId}/studio/reports/brand`,
      headers: { cookie: session.cookie },
    });
    expect(response.json()).toStrictEqual({ suppressed: true, floor: 10 });
  });

  it("refuses a caller who is not in the business", async () => {
    const outsider = await sessionFor(app, { jurisdiction: "AU" });
    const response = await app.inject({
      method: "GET",
      url: `/api/${randomUUID()}/studio/reports/brand`,
      headers: { cookie: outsider.cookie },
    });
    expect([401, 403, 404]).toContain(response.statusCode);
  });

  it("question_response_constraints: the app role cannot read per-user answers", async () => {
    const result = await db.execute<{ allowed: boolean }>(
      sql`SELECT has_table_privilege('yourtal_app', 'campaign.question_response', 'SELECT') AS allowed`,
    );
    expect(result.rows[0]?.allowed).toBe(false);
  });
});
