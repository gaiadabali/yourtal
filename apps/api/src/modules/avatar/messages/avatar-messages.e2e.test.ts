import { sql } from "drizzle-orm";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AVATAR_MESSAGES_PER_BUSINESS_PER_DAY,
  avatarInboxPageSchema,
  avatarMessageSentSchema,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { studioCompetitionListSchema } from "@yourtal/contracts/competition/competition";
import { studioHandoverListSchema } from "@yourtal/contracts/reward/holding-handover";
import { businessMembers } from "../../business/persistence/schema/business-member.table";
import { giveMailbox } from "../../reward/handover/handover-e2e.helpers";
import { OFF_PROVIDER } from "../contacts/avatar-contact-provider";
import {
  bootApp,
  business,
  claimedHolding,
  db,
  drawAndFindPrize,
  enter,
  key,
  memberWithAvatar,
  openCompetition,
  outboxFor,
  sessionFor,
  unknownId,
  type Business,
} from "./avatar-messages-e2e.helpers";

/**
 * WP4-T6 end to end (AVATAR_INBOX and AVATAR_MESSAGES on): a business messages the avatar behind
 * one of its own entries, claims or prizes. Another business's target is a 404 like a missing
 * one, both daily limits hold, each channel reaches the member, and no answer carries a contact.
 */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp({ inbox: true, messages: true });
});
afterAll(async () => {
  await app.close();
});

const message = (shop: Business, payload: unknown, cookie = shop.owner.cookie) =>
  app.inject({
    method: "POST",
    url: `/api/${shop.businessId}/studio/avatar-messages`,
    headers: { cookie, ...key() },
    payload: payload as object,
  });

const hello = (target: object, channel: "email" | "text" | "post" = "text") => ({
  target,
  channel,
  subject: "About your entry",
  body: "Thanks for entering. Your prize is ready.",
});

async function setup() {
  const shop = await business(app);
  const competitionId = await openCompetition(app, shop);
  const member = await memberWithAvatar(app);
  const entryId = await enter(app, member, competitionId);
  return { shop, competitionId, member, entryId };
}

const recorded = async (businessId: string, targetId: string): Promise<number> =>
  (
    await db.execute<{ n: number }>(
      sql`SELECT count(*)::int AS n FROM identity.avatar_message WHERE business_id = ${businessId} AND target_id = ${targetId}`,
    )
  ).rows[0]?.n ?? 0;

const inboxOf = async (member: { cookie: string }) =>
  avatarInboxPageSchema.parse(
    (
      await app.inject({
        method: "GET",
        url: "/api/me/avatar/inbox",
        headers: { cookie: member.cookie },
      })
    ).json(),
  );

describe("the Studio lists tell the page that messaging is on", () => {
  it("reports messagesAvailable on the competitions list and the handovers queue", async () => {
    const { shop } = await setup();
    const get = (path: string) =>
      app.inject({
        method: "GET",
        url: `/api/${shop.businessId}/studio/${path}`,
        headers: { cookie: shop.owner.cookie },
      });
    const competitions = await get("competitions");
    expect(studioCompetitionListSchema.parse(competitions.json()).availability).toMatchObject({
      messagesAvailable: true,
    });
    const handovers = await get("handovers");
    expect(studioHandoverListSchema.parse(handovers.json())).toMatchObject({
      messagesAvailable: true,
    });
  });
});

describe("each channel reaches the member", () => {
  it("email goes to the avatar's Spambank address and never to the member's own", async () => {
    const { shop, member, entryId } = await setup();
    const mailbox = await giveMailbox(member.userId);

    const sent = await message(shop, hello({ entryId }, "email"));
    expect(sent.statusCode, sent.body).toBe(201);
    expect(avatarMessageSentSchema.parse(sent.json())).toMatchObject({
      channel: "email",
      state: "sent",
      demo: false,
    });
    // The business is told that it was sent, never where.
    for (const secret of [member.userId, member.email, mailbox]) {
      expect(sent.body).not.toContain(secret);
    }

    const mails = await outboxFor(mailbox);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ category: "avatar_message" });
    expect(mails[0]?.subject).toBe("1.5.a Test Business via YourTal: About your entry");
    expect(mails[0]?.body).toContain("Your prize is ready.");
    expect(await outboxFor(member.email)).toEqual([]);
    expect(await recorded(shop.businessId, entryId)).toBe(1);
  });

  it("a text becomes a demo item in the member's inbox, sent as the business", async () => {
    const { shop, member, entryId } = await setup();
    const sent = await message(shop, hello({ entryId }, "text"));
    expect(sent.statusCode, sent.body).toBe(201);
    expect(avatarMessageSentSchema.parse(sent.json())).toMatchObject({
      channel: "text",
      state: "recorded",
      demo: true,
    });
    expect(sent.body).not.toContain(member.userId);

    const page = await inboxOf(member);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({
      channel: "text",
      senderLabel: "1.5.a Test Business",
      subject: "About your entry",
      simulated: true,
      source: "business",
      state: "unread",
    });
  });

  it("post, to a claim's holding id, becomes a demo post item", async () => {
    const shop = await business(app);
    const member = await memberWithAvatar(app);
    const claimId = await claimedHolding(app, shop, member, "post");

    const sent = await message(shop, hello({ claimId }, "post"));
    expect(sent.statusCode, sent.body).toBe(201);
    expect(avatarMessageSentSchema.parse(sent.json())).toMatchObject({
      channel: "post",
      demo: true,
    });
    expect((await inboxOf(member)).items[0]).toMatchObject({ channel: "post", source: "business" });
  });

  it("a winner's prize holding is a target too", async () => {
    const { shop, competitionId, member } = await setup();
    const prizeHoldingId = await drawAndFindPrize(app, shop, competitionId);

    const sent = await message(shop, hello({ prizeHoldingId }, "text"));
    expect(sent.statusCode, sent.body).toBe(201);
    expect((await inboxOf(member)).items.map((i) => i.source)).toContain("business");
  });
});

describe("only the business's own targets", () => {
  it("answers another business's entry, claim and prize exactly like a missing one", async () => {
    const mine = await setup();
    const theirs = await business(app);
    const member = await memberWithAvatar(app);
    const claimId = await claimedHolding(app, mine.shop, member, "post");
    const prizeHoldingId = await drawAndFindPrize(app, mine.shop, mine.competitionId);

    for (const field of ["entryId", "claimId", "prizeHoldingId"] as const) {
      const real = { entryId: mine.entryId, claimId, prizeHoldingId }[field];
      const foreign = await message(theirs, hello({ [field]: real }));
      const missing = await message(theirs, hello({ [field]: unknownId() }));
      expect(foreign.statusCode, field).toBe(404);
      expect(foreign.json()).toEqual({ ...missing.json() });
      expect(foreign.json<{ code: string }>().code).toBe("target_not_found");
    }
    // Nothing was recorded or delivered for the foreign tries.
    expect(await recorded(theirs.businessId, mine.entryId)).toBe(0);
    expect((await inboxOf(mine.member)).items).toHaveLength(0);
  });

  it("is refused for another business's tenant path and for a role that cannot edit", async () => {
    const { shop, entryId } = await setup();
    const stranger = await business(app);
    const asStranger = await app.inject({
      method: "POST",
      url: `/api/${shop.businessId}/studio/avatar-messages`,
      headers: { cookie: stranger.owner.cookie, ...key() },
      payload: hello({ entryId }),
    });
    expect(asStranger.statusCode).toBe(403);

    const analyst = await sessionFor(app, { jurisdiction: "AU" });
    await db.insert(businessMembers).values({
      businessId: shop.businessId,
      userId: analyst.userId,
      role: "analyst",
      invitedByUserId: shop.owner.userId,
      joinedAt: new Date(),
    });
    expect((await message(shop, hello({ entryId }), analyst.cookie)).statusCode).toBe(403);
    expect(
      (await message(shop, hello({ entryId }), (await memberWithAvatar(app)).cookie)).statusCode,
    ).toBe(403);
    expect(await recorded(shop.businessId, entryId)).toBe(0);
  });

  it("refuses a target that names more than one thing or a member", async () => {
    const { shop, entryId } = await setup();
    for (const target of [{ entryId, claimId: entryId }, { userId: "u1" }, {}]) {
      expect((await message(shop, hello(target))).statusCode).toBe(400);
    }
    const long = { ...hello({ entryId }), body: "x".repeat(1001) };
    expect((await message(shop, long)).statusCode).toBe(400);
  });
});

describe("the limits", () => {
  it("allows one message per target per day, and another target is still open", async () => {
    const { shop, competitionId, entryId } = await setup();
    const second = await enter(app, await memberWithAvatar(app), competitionId);

    expect((await message(shop, hello({ entryId }))).statusCode).toBe(201);
    const again = await message(shop, hello({ entryId }, "text"));
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: "message_already_sent_today" });
    expect(await recorded(shop.businessId, entryId)).toBe(1);
    expect((await message(shop, hello({ entryId: second }))).statusCode).toBe(201);
  });

  it("stops a business at 200 a day and records nothing past it", async () => {
    const { shop, entryId, member } = await setup();
    await db.execute(sql`
      INSERT INTO identity.avatar_message (business_id, user_id, region, target_kind, target_id, channel, subject, body)
      SELECT ${shop.businessId}, 'filler', 'AU', 'entry', gen_random_uuid()::text, 'text', 's', 'b'
        FROM generate_series(1, ${AVATAR_MESSAGES_PER_BUSINESS_PER_DAY - 1})`);

    expect((await message(shop, hello({ entryId }))).statusCode).toBe(201);
    const next = await enter(app, await memberWithAvatar(app), await openCompetition(app, shop));
    const over = await message(shop, hello({ entryId: next }));
    expect(over.statusCode).toBe(429);
    expect(over.json()).toMatchObject({ code: "business_daily_limit" });
    expect(await recorded(shop.businessId, next)).toBe(0);
    expect((await inboxOf(member)).items).toHaveLength(1);
  });

  it("holds when two sends race for the last place", async () => {
    const { shop, competitionId, entryId } = await setup();
    const other = await enter(app, await memberWithAvatar(app), competitionId);
    await db.execute(sql`
      INSERT INTO identity.avatar_message (business_id, user_id, region, target_kind, target_id, channel, subject, body)
      SELECT ${shop.businessId}, 'filler', 'AU', 'entry', gen_random_uuid()::text, 'text', 's', 'b'
        FROM generate_series(1, ${AVATAR_MESSAGES_PER_BUSINESS_PER_DAY - 1})`);
    const results = await Promise.all([
      message(shop, hello({ entryId })),
      message(shop, hello({ entryId: other })),
    ]);
    expect(results.map((r) => r.statusCode).sort()).toEqual([201, 429]);
  });
});

describe("an avatar that cannot be reached", () => {
  it("is a 409 and nothing is recorded: no mailbox for email", async () => {
    const { shop, entryId } = await setup();
    const refused = await message(shop, hello({ entryId }, "email"));
    expect(refused.statusCode).toBe(409);
    expect(refused.json()).toMatchObject({ code: "avatar_unreachable" });
    expect(await recorded(shop.businessId, entryId)).toBe(0);
  });
});

describe("an avatar with no phone or P.O. Box", () => {
  let bare: NestFastifyApplication;
  beforeAll(async () => {
    bare = await bootApp({ inbox: true, messages: true, provider: OFF_PROVIDER });
  });
  afterAll(async () => {
    await bare.close();
  });

  it("cannot be texted or posted to, and nothing is recorded", async () => {
    const shop = await business(bare);
    const competitionId = await openCompetition(bare, shop);
    const member = await memberWithAvatar(bare);
    const entryId = await enter(bare, member, competitionId);
    for (const channel of ["text", "post"] as const) {
      const refused = await bare.inject({
        method: "POST",
        url: `/api/${shop.businessId}/studio/avatar-messages`,
        headers: { cookie: shop.owner.cookie, ...key() },
        payload: hello({ entryId }, channel),
      });
      expect(refused.statusCode, channel).toBe(409);
      expect(refused.json()).toMatchObject({ code: "avatar_unreachable" });
    }
    expect(await recorded(shop.businessId, entryId)).toBe(0);
  });
});
