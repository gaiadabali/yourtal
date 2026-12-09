import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { CampaignReportResult } from "@yourtal/contracts/report";
import { AppModule } from "../../app.module";
import { createAppDb } from "../../shared/persistence/drizzle-client";
import { seedBusinessMembership } from "../../shared/testing/seed-business-membership";
import { seedChannelBatch } from "../../shared/testing/seed-channel-batches";
import { sessionFor } from "../../shared/testing/session-for";

/**
 * WP5-T5 over the real HTTP stack: "channels in this plan" on a campaign's report, behind
 * CHANNEL_BREAKDOWN. Two apps boot, one with the flag on and one with it off, because the flag is
 * read when the app boots.
 */
const db = createAppDb(process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"]!);
let on: NestFastifyApplication;
let off: NestFastifyApplication;

async function boot(flag: "true" | "false"): Promise<NestFastifyApplication> {
  const original = process.env["CHANNEL_BREAKDOWN"];
  process.env["CHANNEL_BREAKDOWN"] = flag;
  try {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
    await app.init();
    await app.getHttpAdapter().getInstance().ready();
    return app;
  } finally {
    if (original === undefined) delete process.env["CHANNEL_BREAKDOWN"];
    else process.env["CHANNEL_BREAKDOWN"] = original;
  }
}

beforeAll(async () => {
  on = await boot("true");
  off = await boot("false");
});

afterAll(async () => {
  await on.close();
  await off.close();
});

async function seedCampaign(businessId: string): Promise<string> {
  const campaignId = randomUUID();
  await db.execute(sql`
    INSERT INTO campaign.campaigns
      (id, kind, title, merchant_id, merchant_name, synopsis, duration_seconds,
       estimated_data_mb, reward_points, question_count, scoring_rule, lifecycle_state,
       published_at, business_id, region, audience, content_category, poster_url,
       teaser_url, hls_url, aspect, estimated_bytes, starts_at, ends_at, open_viewing,
       teaser_start_seconds)
    VALUES
      (${campaignId}, 'long_form', 'Channel breakdown e2e', ${businessId}, 'Channel e2e Merchant',
       'Exercises WP5-T5.', 30, 10, 100, 1, 'base_only', 'live',
       now(), ${businessId}, 'AU', 'all_ages', 'food-and-drink',
       'https://cdn.example.com/poster.jpg', 'https://cdn.example.com/teaser.mp4',
       'https://cdn.example.com/manifest.m3u8', '9:16', 1000000, now(), now() + interval '30 days',
       false, 0)
  `);
  return campaignId;
}

/** A business, its campaign and the batches the plan describes: print, mail, TV and radio. */
async function seedPlan() {
  const session = await sessionFor(on, { jurisdiction: "AU" });
  const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
  const campaignId = await seedCampaign(businessId);
  await seedChannelBatch(db, { campaignId, channel: "print_code", redeemed: 14 });
  await seedChannelBatch(db, { campaignId, channel: "direct_mail", redeemed: 10, voided: 5 });
  const broadcast = { campaignId, channel: "broadcast_response" } as const;
  await seedChannelBatch(db, { ...broadcast, medium: "tv", redeemed: 30 });
  await seedChannelBatch(db, { ...broadcast, medium: "radio", redeemed: 3 });
  return { session, businessId, campaignId };
}

const reportUrl = (businessId: string, campaignId: string) =>
  `/api/${businessId}/studio/reports/campaigns/${campaignId}`;

describe("channels in this plan", () => {
  it("shows print, direct mail, TV and radio apart, and hides a small one", async () => {
    const { session, businessId, campaignId } = await seedPlan();
    const response = await on.inject({
      method: "GET",
      url: reportUrl(businessId, campaignId),
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    const body = response.json<CampaignReportResult>();
    // No watch sessions, so the report itself is suppressed; the code entries are their own population.
    expect(body.suppressed).toBe(true);
    expect(body.channelBreakdown).toStrictEqual([
      { channel: "broadcast_response", medium: "radio", redemptions: null },
      { channel: "broadcast_response", medium: "tv", redemptions: 30 },
      // Five voided entries do not count: 10 entered, so it sits exactly on the floor.
      { channel: "direct_mail", medium: null, redemptions: 10 },
      { channel: "print_code", medium: null, redemptions: 14 },
    ]);
  });

  it("is absent with the flag off", async () => {
    const { session, businessId, campaignId } = await seedPlan();
    const response = await off.inject({
      method: "GET",
      url: reportUrl(businessId, campaignId),
      headers: { cookie: session.cookie },
    });
    expect(response.statusCode).toBe(200);
    expect(response.json<Record<string, unknown>>()).not.toHaveProperty("channelBreakdown");
  });

  it("is not readable by another business", async () => {
    const { campaignId } = await seedPlan();
    const other = await sessionFor(on, { jurisdiction: "AU" });
    const otherBusinessId = await seedBusinessMembership(db, {
      userId: other.userId,
      role: "owner",
    });
    const response = await on.inject({
      method: "GET",
      url: reportUrl(otherBusinessId, campaignId),
      headers: { cookie: other.cookie },
    });
    expect(response.statusCode).toBe(404);
    expect(response.body).not.toContain("channelBreakdown");
  });
});

describe("the batch medium", () => {
  const create = async (payload: Record<string, unknown>) => {
    const session = await sessionFor(on, { jurisdiction: "AU" });
    const businessId = await seedBusinessMembership(db, { userId: session.userId, role: "owner" });
    const campaignId = await seedCampaign(businessId);
    const response = await on.inject({
      method: "POST",
      url: `/api/${businessId}/studio/campaigns/${campaignId}/participation-codes`,
      headers: { cookie: session.cookie, "idempotency-key": randomUUID() },
      payload: { kind: "per_member", count: 1, ...payload },
    });
    return { response, session, businessId, campaignId };
  };

  it("is stored for a broadcast batch and comes back on the list", async () => {
    const { response, session, businessId, campaignId } = await create({
      channel: "broadcast_response",
      medium: "radio",
    });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<{ medium: string }>().medium).toBe("radio");
    const list = await on.inject({
      method: "GET",
      url: `/api/${businessId}/studio/campaigns/${campaignId}/participation-codes`,
      headers: { cookie: session.cookie },
    });
    expect(list.json<{ batches: { medium: string | null }[] }>().batches[0]?.medium).toBe("radio");
  });

  it("is refused on any other channel", async () => {
    const { response } = await create({ channel: "print_code", medium: "tv" });
    expect(response.statusCode).toBe(400);
  });

  it("stays null when a broadcast batch does not say", async () => {
    const { response } = await create({ channel: "broadcast_response" });
    expect(response.statusCode, response.body).toBe(201);
    expect(response.json<{ medium: string | null }>().medium).toBeNull();
  });
});
