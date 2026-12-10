import { sql } from "drizzle-orm";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  holdingClaimViewSchema,
  holdingPickupCodeSchema,
  studioHandoverListSchema,
  studioHandoverSchema,
} from "@yourtal/contracts/reward/holding-handover";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { sessionFor } from "../../../shared/testing/session-for";
import {
  HOUR,
  bootApp,
  business,
  campaignWithLines,
  db,
  giveMailbox,
  key,
  pairedDevice,
  seedHolding,
} from "./handover-e2e.helpers";

/**
 * WP3-T5 end to end (REWARD_HANDOVERS on): a member claims a freebie or prize by email or post,
 * the business sees the AVATAR only in Studio, marks it sent, and the member confirms it arrived.
 * The business never receives the member's user id, real email, or a demo P.O. Box.
 */
process.env["COMPETITIONS_STAGING_MODE"] = "true";

let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp(true);
});
afterAll(async () => {
  await app.close();
});

async function setup(methods: readonly string[], kind: "freebie" | "prize" = "freebie") {
  const shop = await business(app);
  const campaignId = await campaignWithLines(app, shop, [
    { lineNo: 1, kind, title: "Free coffee", handoverMethods: methods },
  ]);
  const member = await sessionFor(app, { jurisdiction: "AU" });
  const holdingId = await seedHolding({
    userId: member.userId,
    businessId: shop.businessId,
    kind,
    campaignId,
    lineNo: 1,
    claimStep: kind === "prize" ? "to_claim" : null,
  });
  return { shop, member, holdingId };
}

const claim = (cookie: string, holdingId: string, method: string) =>
  app.inject({
    method: "POST",
    url: `/api/wallet/holdings/${holdingId}/claim`,
    headers: { cookie },
    payload: { method },
  });
const received = (cookie: string, holdingId: string) =>
  app.inject({
    method: "POST",
    url: `/api/wallet/holdings/${holdingId}/received`,
    headers: { cookie },
  });
const queue = (cookie: string, tenantId: string, tab?: string) =>
  app.inject({
    method: "GET",
    url: `/api/${tenantId}/studio/handovers${tab === undefined ? "" : `?tab=${tab}`}`,
    headers: { cookie },
  });
const markSent = (cookie: string, tenantId: string, holdingId: string) =>
  app.inject({
    method: "POST",
    url: `/api/${tenantId}/studio/handovers/${holdingId}/sent`,
    headers: { cookie },
  });
const avatarOf = async (cookie: string) =>
  (await app.inject({ method: "GET", url: "/api/avatar/me", headers: { cookie } })).json<{
    name: string;
    poBox: { state: string; simulated?: boolean };
  }>();

describe("an email claim", () => {
  it("goes claim, Studio queue, sent, received, and the business sees only the avatar", async () => {
    const { shop, member, holdingId } = await setup(["counter", "email"]);
    const address = await giveMailbox(member.userId);
    const avatar = await avatarOf(member.cookie);

    const made = await claim(member.cookie, holdingId, "email");
    expect(made.statusCode, made.body).toBe(201);
    expect(holdingClaimViewSchema.parse(made.json())).toMatchObject({
      holdingId,
      method: "email",
      state: "requested",
      demoAddress: false,
      sentAt: null,
    });

    const todo = await queue(shop.owner.cookie, shop.businessId);
    expect(todo.statusCode, todo.body).toBe(200);
    const list = studioHandoverListSchema.parse(todo.json());
    expect(list.available).toBe(true);
    expect(list.handovers).toHaveLength(1);
    expect(list.handovers[0]).toMatchObject({
      holdingId,
      itemTitle: "Free coffee",
      itemKind: "freebie",
      source: "campaign",
      method: "email",
      state: "requested",
      addressIsDemo: false,
      avatar: {
        avatarName: avatar.name,
        avatarEmail: address,
        avatarPhone: null,
        avatarPoBox: null,
      },
    });
    // Never the member's id or the address they signed up with.
    expect(todo.body).not.toContain(member.userId);
    expect(todo.body).not.toContain(member.email);

    // The member cannot confirm before it is sent.
    const early = await received(member.cookie, holdingId);
    expect(early.statusCode).toBe(409);
    expect(early.json()).toMatchObject({ code: "claim_not_sent" });

    const sent = await markSent(shop.owner.cookie, shop.businessId, holdingId);
    expect(sent.statusCode, sent.body).toBe(200);
    expect(studioHandoverSchema.parse(sent.json())).toMatchObject({ state: "sent" });
    expect(sent.json<{ sentAt: string }>().sentAt).toBeTruthy();
    // A replay is the same row.
    const again = await markSent(shop.owner.cookie, shop.businessId, holdingId);
    expect(again.statusCode).toBe(200);
    expect(again.json()).toEqual(sent.json());
    expect(
      studioHandoverListSchema.parse((await queue(shop.owner.cookie, shop.businessId)).json())
        .handovers,
    ).toEqual([]);
    expect(
      studioHandoverListSchema.parse(
        (await queue(shop.owner.cookie, shop.businessId, "sent")).json(),
      ).handovers,
    ).toHaveLength(1);

    const held = walletHoldingsSchema.parse(
      (
        await app.inject({
          method: "GET",
          url: "/api/wallet/holdings",
          headers: { cookie: member.cookie },
        })
      ).json(),
    );
    expect(held.freebies.find((h) => h.holdingId === holdingId)?.handover?.claim).toMatchObject({
      state: "sent",
    });

    const done = await received(member.cookie, holdingId);
    expect(done.statusCode, done.body).toBe(200);
    expect(holdingClaimViewSchema.parse(done.json())).toMatchObject({ state: "received" });
    expect((await received(member.cookie, holdingId)).json()).toEqual(done.json());
    const row = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(row.rows[0]?.state).toBe("used");
    const events = await db.execute<{ event: string; external_ref: string }>(
      sql`SELECT event, external_ref FROM reward.holding_event WHERE holding_id = ${holdingId}`,
    );
    expect(events.rows).toEqual([{ event: "used", external_ref: `used:${holdingId}` }]);
    const finished = studioHandoverListSchema.parse(
      (await queue(shop.owner.cookie, shop.businessId, "done")).json(),
    );
    expect(finished.handovers.map((h) => h.state)).toEqual(["received"]);
  });

  it("needs an avatar email, and refuses a way the business did not allow", async () => {
    const { member, holdingId } = await setup(["counter", "email"]);
    const noMailbox = await claim(member.cookie, holdingId, "email");
    expect(noMailbox.statusCode).toBe(409);
    expect(noMailbox.json()).toMatchObject({ code: "avatar_email_needed" });
    const byPost = await claim(member.cookie, holdingId, "post");
    expect(byPost.statusCode).toBe(409);
    expect(byPost.json()).toMatchObject({ code: "method_not_allowed" });
    expect((await claim(member.cookie, holdingId, "carrier-pigeon")).statusCode).toBe(400);
  });
});

describe("a post claim to a demo P.O. Box", () => {
  it("reaches the business as null with addressIsDemo, and only one claim or code can hold the item", async () => {
    const { shop, member, holdingId } = await setup(["counter", "post"]);
    const address = await giveMailbox(member.userId);
    const avatar = await avatarOf(member.cookie);
    expect(avatar.poBox).toMatchObject({ state: "issued", simulated: true });

    // A code made first is cancelled by the claim.
    const code = holdingPickupCodeSchema.parse(
      (
        await app.inject({
          method: "POST",
          url: `/api/wallet/holdings/${holdingId}/pickup`,
          headers: { cookie: member.cookie },
        })
      ).json(),
    );
    const device = await pairedDevice(shop.businessId);

    const made = await claim(member.cookie, holdingId, "post");
    expect(made.statusCode, made.body).toBe(201);
    expect(holdingClaimViewSchema.parse(made.json())).toMatchObject({
      method: "post",
      demoAddress: true,
    });
    const lookup = await app.inject({
      method: "POST",
      url: "/api/counter/pickups/lookup",
      headers: { authorization: `Bearer ${device.secret}` },
      payload: { code: code.code },
    });
    expect(lookup.statusCode).toBe(409);

    const list = studioHandoverListSchema.parse(
      (await queue(shop.owner.cookie, shop.businessId)).json(),
    );
    expect(list.handovers[0]).toMatchObject({
      method: "post",
      addressIsDemo: true,
      avatar: {
        avatarName: avatar.name,
        avatarEmail: address,
        avatarPoBox: null,
        avatarPhone: null,
      },
    });
    const text = JSON.stringify(list);
    expect(text).not.toContain("(demo)");
    expect(text).not.toContain(member.userId);
    expect(text).not.toContain(member.email);

    const second = await claim(member.cookie, holdingId, "post");
    expect(second.statusCode).toBe(409);
    expect(second.json()).toMatchObject({ code: "already_claimed" });
    const pickup = await app.inject({
      method: "POST",
      url: `/api/wallet/holdings/${holdingId}/pickup`,
      headers: { cookie: member.cookie },
    });
    expect(pickup.statusCode).toBe(409);
    expect(pickup.json()).toMatchObject({ code: "already_claimed" });
    // Nothing is posted to a demo box, yet the member still sees it sent and confirms it.
    expect((await markSent(shop.owner.cookie, shop.businessId, holdingId)).statusCode).toBe(200);
    expect((await received(member.cookie, holdingId)).statusCode).toBe(200);
  });
});

describe("tenant isolation", () => {
  it("shows a business only its own claims, and another business's item is a 404 or a 403", async () => {
    const mine = await setup(["counter", "email"]);
    const theirs = await setup(["counter", "email"]);
    await giveMailbox(mine.member.userId);
    await giveMailbox(theirs.member.userId);
    expect((await claim(mine.member.cookie, mine.holdingId, "email")).statusCode).toBe(201);
    expect((await claim(theirs.member.cookie, theirs.holdingId, "email")).statusCode).toBe(201);

    const seen = studioHandoverListSchema.parse(
      (await queue(mine.shop.owner.cookie, mine.shop.businessId)).json(),
    );
    expect(seen.handovers.map((h) => h.holdingId)).toEqual([mine.holdingId]);

    const crossed = await markSent(mine.shop.owner.cookie, mine.shop.businessId, theirs.holdingId);
    expect(crossed.statusCode).toBe(404);
    expect(crossed.json()).toMatchObject({ code: "handover_not_found" });
    const missing = await markSent(
      mine.shop.owner.cookie,
      mine.shop.businessId,
      "11111111-1111-4111-8111-111111111111",
    );
    expect(missing.json()).toEqual(crossed.json());
    // Reaching into another tenant's path is refused by authorization, not answered.
    expect((await queue(mine.shop.owner.cookie, theirs.shop.businessId)).statusCode).toBe(403);
    expect(
      (await markSent(mine.shop.owner.cookie, theirs.shop.businessId, theirs.holdingId)).statusCode,
    ).toBe(403);
    // A member is not the business.
    expect((await queue(mine.member.cookie, mine.shop.businessId)).statusCode).toBe(403);
    const still = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding_claim WHERE holding_id = ${theirs.holdingId}`,
    );
    expect(still.rows[0]?.state).toBe("requested");
    // Another member's holding is not claimable.
    expect((await claim(mine.member.cookie, theirs.holdingId, "email")).statusCode).toBe(404);
  });
});

describe("a competition prize", () => {
  it("is claimed by post, queued for the business as a competition prize, and settled through the vault", async () => {
    const shop = await business(app);
    const created = await app.inject({
      method: "POST",
      url: `/api/${shop.businessId}/studio/competitions`,
      headers: { cookie: shop.owner.cookie, ...key() },
      payload: {
        title: "Win a hamper",
        prizeTitle: "Picnic hamper",
        terms: "One entry per member. Adults only. Drawn at random after it closes.",
        opensAt: new Date(Date.now() - HOUR).toISOString(),
        closesAt: new Date(Date.now() + 24 * HOUR).toISOString(),
        jurisdiction: "NSW",
      },
    });
    expect(created.statusCode, created.body).toBe(201);
    const competitionId = created.json<{ competitionId: string }>().competitionId;
    const member = await sessionFor(app, { jurisdiction: "AU" });
    await giveMailbox(member.userId);
    await avatarOf(member.cookie);
    const prizeId = await seedHolding({
      userId: member.userId,
      businessId: shop.businessId,
      kind: "prize",
      title: "Picnic hamper",
      externalRef: `competition-prize:${competitionId}`,
    });

    // The competition says counter only until the business allows more.
    expect((await claim(member.cookie, prizeId, "post")).json()).toMatchObject({
      code: "method_not_allowed",
    });
    await db.execute(
      sql`UPDATE competition.competition SET prize_handover_methods = ARRAY['post', 'email']
           WHERE id = ${competitionId}`,
    );
    expect((await claim(member.cookie, prizeId, "post")).statusCode).toBe(201);

    const row = await db.execute<{ state: string; claim_step: string }>(
      sql`SELECT state, claim_step FROM reward.holding WHERE id = ${prizeId}`,
    );
    expect(row.rows[0]).toEqual({ state: "ready", claim_step: "with_business" });
    const events = await db.execute<{ external_ref: string }>(
      sql`SELECT external_ref FROM reward.holding_event WHERE holding_id = ${prizeId}`,
    );
    expect(events.rows).toEqual([{ external_ref: `prize-with_business:${prizeId}` }]);

    const list = studioHandoverListSchema.parse(
      (await queue(shop.owner.cookie, shop.businessId)).json(),
    );
    expect(list.handovers[0]).toMatchObject({
      holdingId: prizeId,
      itemKind: "prize",
      source: "competition",
      itemTitle: "Picnic hamper",
    });

    // The vault's own step settles the claim too.
    const vault = await app.inject({
      method: "POST",
      url: `/api/wallet/prizes/${prizeId}/claim`,
      headers: { cookie: member.cookie, ...key() },
      payload: { action: "mark_received" },
    });
    expect(vault.statusCode, vault.body).toBe(200);
    const settled = await db.execute<{
      state: string;
      sent_at: Date | null;
      received_at: Date | null;
    }>(
      sql`SELECT state, sent_at, received_at FROM reward.holding_claim WHERE holding_id = ${prizeId}`,
    );
    expect(settled.rows[0]?.state).toBe("received");
    expect(settled.rows[0]?.sent_at).not.toBeNull();
    expect(settled.rows[0]?.received_at).not.toBeNull();
  });

  it("a prize claimed by email is received through the new route, as the vault records it", async () => {
    const { shop, member, holdingId } = await setup(["email"], "prize");
    await giveMailbox(member.userId);
    expect((await claim(member.cookie, holdingId, "email")).statusCode).toBe(201);
    expect((await markSent(shop.owner.cookie, shop.businessId, holdingId)).statusCode).toBe(200);
    expect((await received(member.cookie, holdingId)).statusCode).toBe(200);
    const row = await db.execute<{ state: string; claim_step: string }>(
      sql`SELECT state, claim_step FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(row.rows[0]).toEqual({ state: "used", claim_step: "received" });
    const events = await db.execute<{ event: string; external_ref: string }>(
      sql`SELECT event, external_ref FROM reward.holding_event WHERE holding_id = ${holdingId} ORDER BY created_at`,
    );
    expect(events.rows.map((e) => e.external_ref).sort()).toEqual(
      [`prize-received:${holdingId}`, `prize-with_business:${holdingId}`].sort(),
    );
  });
});
