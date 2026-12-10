import { sql } from "drizzle-orm";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { avatarInboxPageSchema } from "@yourtal/contracts/avatar/avatar-inbox";
import {
  bootApp,
  business,
  claimedHolding,
  db,
  drawAndFindPrize,
  enter,
  giveMailbox,
  key,
  memberWithAvatar,
  openCompetition,
  outboxFor,
  suspendMailbox,
  type Business,
} from "../../avatar/messages/avatar-messages-e2e.helpers";
import type { TestSession } from "../../../shared/testing/session-for";

/**
 * WP4-T5 and T7 end to end: the win, claim-sent and parcel notices. A claim marked sent tells the
 * member in the app, mails the avatar's Spambank address for an email claim, and writes a demo
 * parcel for a post claim to a demo P.O. Box. Marking sent twice notifies once, the member's real
 * address is never mailed, and an avatar with no active mailbox gets the in-app notice only.
 */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp({ inbox: true, messages: false });
});
afterAll(async () => {
  await app.close();
});

const markSent = (shop: Business, holdingId: string) =>
  app.inject({
    method: "POST",
    url: `/api/${shop.businessId}/studio/handovers/${holdingId}/sent`,
    headers: { cookie: shop.owner.cookie, ...key() },
  });

const notices = async (member: TestSession, category: string) =>
  (
    await db.execute<{ title: string; body: string }>(
      sql`SELECT title, body FROM me.notification WHERE user_id = ${member.userId} AND category = ${category}`,
    )
  ).rows;

const mailsWithKey = async (prefix: string): Promise<number> =>
  (
    await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM platform.sim_outbox
           WHERE boundary = 'email' AND idempotency_key LIKE ${`${prefix}%`}`,
    )
  ).rows[0]?.n ?? 0;

const inboxOf = async (member: TestSession) =>
  avatarInboxPageSchema.parse(
    (
      await app.inject({
        method: "GET",
        url: "/api/me/avatar/inbox",
        headers: { cookie: member.cookie },
      })
    ).json(),
  );

describe("an email claim marked sent", () => {
  it("tells the member in the app and mails the avatar, once, never the real address", async () => {
    const shop = await business(app);
    const member = await memberWithAvatar(app);
    const mailbox = await giveMailbox(member.userId);
    const holdingId = await claimedHolding(app, shop, member, "email");

    expect((await markSent(shop, holdingId)).statusCode).toBe(200);
    expect((await markSent(shop, holdingId)).statusCode).toBe(200);

    expect(await notices(member, "claim_sent")).toEqual([
      expect.objectContaining({ title: "Free coffee from 1.5.a Test Business was sent" }),
    ]);
    const mails = await outboxFor(mailbox);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({
      category: "avatar_notice",
      subject: "1.5.a Test Business via YourTal: Free coffee from 1.5.a Test Business was sent",
    });
    expect(mails[0]?.body).toContain("From 1.5.a Test Business via YourTal");
    expect(await outboxFor(member.email)).toEqual([]);
    expect((await inboxOf(member)).items).toHaveLength(0);
  });

  it("is the in-app notice only when the avatar has no active mailbox", async () => {
    const shop = await business(app);
    const member = await memberWithAvatar(app);
    const mailbox = await giveMailbox(member.userId);
    const holdingId = await claimedHolding(app, shop, member, "email");
    await suspendMailbox(member.userId);
    expect((await markSent(shop, holdingId)).statusCode).toBe(200);
    expect(await notices(member, "claim_sent")).toHaveLength(1);
    expect(await outboxFor(mailbox)).toEqual([]);
    expect(await mailsWithKey(`claim-sent:${holdingId}`)).toBe(0);
  });
});

describe("a post claim to a demo P.O. Box marked sent", () => {
  it("writes one demo parcel item, however often it is marked sent", async () => {
    const shop = await business(app);
    const member = await memberWithAvatar(app);
    const holdingId = await claimedHolding(app, shop, member, "post");

    expect((await markSent(shop, holdingId)).statusCode).toBe(200);
    expect((await markSent(shop, holdingId)).statusCode).toBe(200);

    const page = await inboxOf(member);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      channel: "post",
      senderLabel: "1.5.a Test Business",
      subject: "Parcel from 1.5.a Test Business: Free coffee",
      simulated: true,
      source: "handover",
    });
    expect(await notices(member, "claim_sent")).toHaveLength(1);
    // A post claim is not mailed.
    expect(await mailsWithKey(`claim-sent:${holdingId}`)).toBe(0);
  });
});

describe("with the avatar inbox off", () => {
  it("keeps the in-app notice and writes no parcel and no mail", async () => {
    const off = await bootApp({ inbox: false, messages: false });
    try {
      const shop = await business(off);
      const member = await memberWithAvatar(off);
      const mailbox = await giveMailbox(member.userId);
      const holdingId = await claimedHolding(off, shop, member, "post");
      const emailHolding = await claimedHolding(off, shop, member, "email");
      for (const id of [holdingId, emailHolding]) {
        const sent = await off.inject({
          method: "POST",
          url: `/api/${shop.businessId}/studio/handovers/${id}/sent`,
          headers: { cookie: shop.owner.cookie, ...key() },
        });
        expect(sent.statusCode).toBe(200);
      }
      expect(await notices(member, "claim_sent")).toHaveLength(2);
      const parcels = await db.execute<{ n: number }>(
        sql`SELECT count(*)::int AS n FROM identity.avatar_inbox_item WHERE user_id = ${member.userId}`,
      );
      expect(parcels.rows[0]?.n).toBe(0);
      expect(await outboxFor(mailbox)).toEqual([]);
    } finally {
      await off.close();
    }
  });
});

describe("a competition win", () => {
  it("also mails the winner's avatar address, once, and never the real address", async () => {
    const shop = await business(app);
    const competitionId = await openCompetition(app, shop);
    const member = await memberWithAvatar(app);
    const mailbox = await giveMailbox(member.userId);
    await enter(app, member, competitionId);

    await drawAndFindPrize(app, shop, competitionId);

    expect(await notices(member, "competition_won")).toHaveLength(1);
    const mails = await outboxFor(mailbox);
    expect(mails).toHaveLength(1);
    expect(mails[0]?.subject).toMatch(/^1\.5\.a Test Business via YourTal: .+ won a competition$/);
    expect(mails[0]?.body).toContain("Two nights for two");
    expect(await outboxFor(member.email)).toEqual([]);
  });

  it("is the in-app notice only without an active mailbox", async () => {
    const shop = await business(app);
    const competitionId = await openCompetition(app, shop);
    const member = await memberWithAvatar(app);
    await enter(app, member, competitionId);
    await drawAndFindPrize(app, shop, competitionId);
    expect(await notices(member, "competition_won")).toHaveLength(1);
    expect(await outboxFor(member.email)).toEqual([]);
    expect(await mailsWithKey(`competition-won:${competitionId}`)).toBe(0);
  });
});
