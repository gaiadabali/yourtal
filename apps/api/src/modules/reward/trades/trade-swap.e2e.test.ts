import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { FastifyAdapter } from "@nestjs/platform-fastify";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Test } from "@nestjs/testing";
import { ZodValidationPipe } from "nestjs-zod";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { tradeOfferListSchema, tradeOfferViewSchema } from "@yourtal/contracts/reward/trade";
import { AppModule } from "../../../app.module";
import { sessionFor, type TestSession } from "../../../shared/testing/session-for";
import { db, key, seedHolding } from "../handover/handover-e2e.helpers";
import { TRADE_SWAP } from "../reward.tokens";

/** WP2-T6 over HTTP and Postgres: swaps of prizes, instant gifts and freebies. */
async function boot(swap: boolean): Promise<NestFastifyApplication> {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(TRADE_SWAP)
    .useValue(swap)
    .compile();
  const app = moduleRef.createNestApplication<NestFastifyApplication>(new FastifyAdapter());
  app.useGlobalPipes(new ZodValidationPipe());
  await app.init();
  await app.getHttpAdapter().getInstance().ready();
  return app;
}

let app: NestFastifyApplication;
let offApp: NestFastifyApplication;
beforeAll(async () => {
  app = await boot(true);
  offApp = await boot(false);
});
afterAll(async () => {
  await app.close();
  await offApp.close();
});

interface Member {
  readonly session: TestSession;
  readonly name: string;
}

async function member(on: NestFastifyApplication = app): Promise<Member> {
  const session = await sessionFor(on, { jurisdiction: "AU" });
  const me = await on.inject({
    method: "GET",
    url: "/api/avatar/me",
    headers: { cookie: session.cookie },
  });
  return { session, name: me.json<{ name: string }>().name };
}

const prizeFor = (m: Member, title = "Weekend away") =>
  seedHolding({
    userId: m.session.userId,
    businessId: "swap-shop",
    kind: "prize",
    title,
    claimStep: "to_claim",
  });
const freebieFor = (m: Member, title = "Free coffee") =>
  seedHolding({ userId: m.session.userId, businessId: "swap-shop", kind: "freebie", title });

const post = (on: NestFastifyApplication, m: Member, url: string, payload?: object) =>
  on.inject({
    method: "POST",
    url,
    headers: { cookie: m.session.cookie, ...key() },
    ...(payload === undefined ? {} : { payload }),
  });

const offerSwap = (a: Member, b: Member, itemId: string, extra: object = {}, on = app) =>
  post(on, a, "/api/wallet/trades", {
    itemKind: "prize",
    itemId,
    recipientAvatarName: b.name,
    priceMinor: null,
    swap: true,
    ...extra,
  });
const counter = (b: Member, offerId: string, holdingId: string) =>
  post(app, b, `/api/wallet/trades/${offerId}/counter`, { holdingId });
const act = (m: Member, offerId: string, action: "accept" | "decline" | "cancel") =>
  post(app, m, `/api/wallet/trades/${offerId}/${action}`);

const ownerOf = async (holdingId: string) =>
  (
    await db.execute<{ user_id: string }>(
      sql`SELECT user_id FROM reward.holding WHERE id = ${holdingId}`,
    )
  ).rows[0]?.user_id;
const offerRow = async (offerId: string) =>
  (
    await db.execute<{ state: string; counter_open: boolean | null }>(sql`
      SELECT o.state, c.open AS counter_open FROM reward.trade_offer o
        LEFT JOIN reward.trade_counter c ON c.offer_id = o.id WHERE o.id = ${offerId}`)
  ).rows[0];
async function trail(m: Member, offerId: string) {
  const res = await app.inject({
    method: "GET",
    url: "/api/wallet/trades",
    headers: { cookie: m.session.cookie },
  });
  const list = tradeOfferListSchema.parse(res.json());
  return { list, offer: list.offers.find((o) => o.offerId === offerId) };
}

/** A swap A offered and B countered: the common start of most cases. */
async function countered() {
  const a = await member();
  const b = await member();
  const aItem = await prizeFor(a, "Weekend away");
  const bItem = await freebieFor(b, "Free coffee");
  const offered = await offerSwap(a, b, aItem);
  expect(offered.statusCode, offered.body).toBe(201);
  const offerId = offered.json<{ offerId: string }>().offerId;
  const answered = await counter(b, offerId, bItem);
  expect(answered.statusCode, answered.body).toBe(200);
  return { a, b, aItem, bItem, offerId };
}

describe("offering a swap", () => {
  it("is refused with 409 feature_off while TRADE_SWAP is off, and giving still works", async () => {
    const a = await member(offApp);
    const b = await member(offApp);
    const item = await prizeFor(a);
    const swap = await offerSwap(a, b, item, {}, offApp);
    expect(swap.statusCode).toBe(409);
    expect(swap.json()).toMatchObject({ code: "feature_off" });
    const gift = await post(offApp, a, "/api/wallet/trades", {
      itemKind: "prize",
      itemId: item,
      recipientAvatarName: b.name,
      priceMinor: null,
    });
    expect(gift.statusCode).toBe(201);
    expect(tradeOfferViewSchema.parse(gift.json())).toMatchObject({ swap: false, counter: null });
    const list = await offApp.inject({
      method: "GET",
      url: "/api/wallet/trades",
      headers: { cookie: a.session.cookie },
    });
    expect(list.json()).toMatchObject({ swapEnabled: false });
  });

  it("reads swapEnabled from the API and shows an open swap with no counter yet", async () => {
    const a = await member();
    const b = await member();
    const res = await offerSwap(a, b, await prizeFor(a));
    expect(res.statusCode).toBe(201);
    const view = tradeOfferViewSchema.parse(res.json());
    expect(view).toMatchObject({ swap: true, counter: null, state: "offered", simulated: false });
    const { list } = await trail(a, view.offerId);
    expect(list.swapEnabled).toBe(true);
  });

  it("refuses a voucher, and a swap with a price, as 400 swap_not_possible", async () => {
    const a = await member();
    const b = await member();
    const voucher = await offerSwap(a, b, randomUUID(), { itemKind: "voucher" });
    expect(voucher.statusCode).toBe(400);
    expect(voucher.json()).toMatchObject({ code: "swap_not_possible" });
    const priced = await offerSwap(a, b, await prizeFor(a), { priceMinor: 500 });
    expect(priced.statusCode).toBe(400);
    expect(priced.json()).toMatchObject({ code: "swap_not_possible" });
  });

  it("refuses an item in a pickup or claim, and one already on offer", async () => {
    const a = await member();
    const b = await member();
    const item = await freebieFor(a);
    await db.execute(sql`INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
      VALUES (${item}, ${a.session.userId}, 'AU', 'swap-shop', ${randomUUID()}, now() + interval '1 hour')`);
    const busy = await offerSwap(a, b, item, { itemKind: "freebie" });
    expect(busy.json()).toMatchObject({ code: "item_in_handover" });
    const open = await prizeFor(a);
    expect((await offerSwap(a, b, open)).statusCode).toBe(201);
    expect((await offerSwap(a, b, open)).json()).toMatchObject({ code: "item_already_offered" });
  });
});

describe("answering a swap", () => {
  it("lets the recipient put up their own holding; the sender then sees what it is", async () => {
    const { a, b, offerId } = await countered();
    const mine = await trail(b, offerId);
    expect(mine.offer).toMatchObject({
      state: "countered",
      direction: "received",
      counter: { title: "Free coffee", kind: "freebie" },
    });
    expect(mine.offer?.audit.map((e) => [e.event, e.actor])).toEqual([
      ["offered", a.name],
      ["countered", b.name],
    ]);
    const theirs = await trail(a, offerId);
    expect(theirs.offer).toMatchObject({ state: "countered", direction: "sent" });
    expect(JSON.stringify(theirs.offer)).not.toContain(b.session.userId);
    expect(await offerRow(offerId)).toMatchObject({ state: "countered", counter_open: true });
  });

  it("answers the wrong party with offer_not_found, and a second answer with not_open", async () => {
    const a = await member();
    const b = await member();
    const stranger = await member();
    const offered = await offerSwap(a, b, await prizeFor(a));
    const offerId = offered.json<{ offerId: string }>().offerId;
    const mineToPut = await freebieFor(b);
    for (const who of [a, stranger]) {
      const res = await counter(who, offerId, await freebieFor(who));
      expect(res.statusCode).toBe(404);
      expect(res.json()).toMatchObject({ code: "offer_not_found" });
    }
    // Accepting before there is a counter is not possible, for either side.
    expect((await act(b, offerId, "accept")).json()).toMatchObject({ code: "not_open" });
    expect((await act(a, offerId, "accept")).json()).toMatchObject({ code: "offer_not_found" });
    expect((await counter(b, offerId, mineToPut)).statusCode).toBe(200);
    expect((await counter(b, offerId, mineToPut)).json()).toMatchObject({ code: "not_open" });
  });

  it("refuses a holding that is not eligible: not theirs, used, expired, in a handover, on offer", async () => {
    const a = await member();
    const b = await member();
    const offerId = (await offerSwap(a, b, await prizeFor(a))).json<{ offerId: string }>().offerId;
    const used = await freebieFor(b);
    await db.execute(sql`UPDATE reward.holding SET state = 'used' WHERE id = ${used}`);
    const lapsed = await freebieFor(b);
    await db.execute(sql`UPDATE reward.holding SET earned_at = now() - interval '5 hours',
      expires_at = now() - interval '1 hour' WHERE id = ${lapsed}`);
    const claiming = await prizeFor(b);
    await db.execute(sql`INSERT INTO reward.holding_claim (holding_id, user_id, region, business_id, method, avatar_snapshot)
      VALUES (${claiming}, ${b.session.userId}, 'AU', 'swap-shop', 'email', '{}'::jsonb)`);
    const picking = await freebieFor(b);
    await db.execute(sql`INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
      VALUES (${picking}, ${b.session.userId}, 'AU', 'swap-shop', ${randomUUID()}, now() + interval '1 hour')`);
    const onOffer = await prizeFor(b);
    expect((await offerSwap(b, await member(), onOffer)).statusCode).toBe(201);

    const cases: [string, string, number][] = [
      [await freebieFor(a), "item_not_tradeable", 409],
      [used, "item_not_tradeable", 409],
      [lapsed, "item_not_tradeable", 409],
      [randomUUID(), "item_not_tradeable", 409],
      [claiming, "item_in_handover", 409],
      [picking, "item_in_handover", 409],
      [onOffer, "item_already_offered", 409],
    ];
    for (const [holdingId, code, status] of cases) {
      const res = await counter(b, offerId, holdingId);
      expect(res.statusCode, `${holdingId} ${res.body}`).toBe(status);
      expect(res.json()).toMatchObject({ code });
    }
    expect(await offerRow(offerId)).toMatchObject({ state: "offered", counter_open: null });
  });

  it("lets one holding back only one open counter", async () => {
    const { b, bItem } = await countered();
    const other = await member();
    const second = await offerSwap(other, b, await prizeFor(other));
    const res = await counter(b, second.json<{ offerId: string }>().offerId, bItem);
    expect(res.json()).toMatchObject({ code: "item_already_offered" });
  });

  it("lets the recipient still decline an offered swap", async () => {
    const a = await member();
    const b = await member();
    const offerId = (await offerSwap(a, b, await prizeFor(a))).json<{ offerId: string }>().offerId;
    expect((await act(a, offerId, "decline")).statusCode).toBe(404);
    expect((await act(b, offerId, "decline")).json()).toMatchObject({ state: "declined" });
    expect(await offerRow(offerId)).toMatchObject({ state: "declined" });
  });
});

describe("deciding on a countered swap", () => {
  it("accept moves both holdings at once, with both audit rows and four holding events", async () => {
    const { a, b, aItem, bItem, offerId } = await countered();
    // The recipient cannot decide; the roles flip once countered.
    expect((await act(b, offerId, "accept")).statusCode).toBe(404);
    expect((await act(b, offerId, "decline")).statusCode).toBe(404);
    const res = await act(a, offerId, "accept");
    expect(res.statusCode, res.body).toBe(200);
    expect(tradeOfferViewSchema.parse(res.json())).toMatchObject({
      state: "accepted",
      swap: true,
      simulated: false,
      counter: { title: "Free coffee", kind: "freebie" },
    });
    expect(await ownerOf(aItem)).toBe(b.session.userId);
    expect(await ownerOf(bItem)).toBe(a.session.userId);
    expect(await offerRow(offerId)).toMatchObject({ state: "accepted", counter_open: false });
    const { offer } = await trail(a, offerId);
    expect(offer?.audit.map((e) => [e.event, e.actor])).toEqual([
      ["offered", a.name],
      ["countered", b.name],
      ["accepted", a.name],
      ["delivered", "YourTal"],
    ]);
    const events = await db.execute<{
      user_id: string;
      event: string;
      counterpart_avatar: string;
      external_ref: string;
    }>(
      sql`SELECT user_id, event, counterpart_avatar, external_ref FROM reward.holding_event
           WHERE external_ref LIKE ${`%:${offerId}`} ORDER BY external_ref`,
    );
    expect(events.rows).toEqual([
      {
        user_id: b.session.userId,
        event: "received",
        counterpart_avatar: a.name,
        external_ref: `trade-received:${offerId}`,
      },
      {
        user_id: a.session.userId,
        event: "sent",
        counterpart_avatar: b.name,
        external_ref: `trade-sent:${offerId}`,
      },
      {
        user_id: a.session.userId,
        event: "received",
        counterpart_avatar: b.name,
        external_ref: `trade-swap-received:${offerId}`,
      },
      {
        user_id: b.session.userId,
        event: "sent",
        counterpart_avatar: a.name,
        external_ref: `trade-swap-sent:${offerId}`,
      },
    ]);
    // Resolved: no longer countered, so accept is the recipient's call, and it is closed.
    expect((await act(b, offerId, "accept")).json()).toMatchObject({ code: "not_open" });
    expect((await act(a, offerId, "accept")).json()).toMatchObject({ code: "offer_not_found" });
  });

  it("refuses and moves nothing when the sender's item has since been used, and cancels the swap", async () => {
    const { a, b, aItem, bItem, offerId } = await countered();
    await db.execute(sql`UPDATE reward.holding SET state = 'used' WHERE id = ${aItem}`);
    const res = await act(a, offerId, "accept");
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: "item_not_tradeable" });
    expect(await ownerOf(aItem)).toBe(a.session.userId);
    expect(await ownerOf(bItem)).toBe(b.session.userId);
    expect(await offerRow(offerId)).toMatchObject({ state: "cancelled", counter_open: false });
    const { offer } = await trail(a, offerId);
    expect(offer?.audit.map((e) => [e.event, e.actor])).toEqual([
      ["offered", a.name],
      ["countered", b.name],
      ["cancelled", "YourTal"],
    ]);
    const moved = await db.execute(
      sql`SELECT 1 FROM reward.holding_event WHERE external_ref LIKE ${`%:${offerId}`}`,
    );
    expect(moved.rows).toHaveLength(0);
  });

  it("refuses and moves nothing when the recipient's item has since lapsed or moved", async () => {
    for (const change of [
      (id: string) =>
        sql`UPDATE reward.holding SET earned_at = now() - interval '5 hours', expires_at = now() - interval '1 hour' WHERE id = ${id}`,
      (id: string) => sql`UPDATE reward.holding SET user_id = 'someone-else' WHERE id = ${id}`,
    ]) {
      const { a, aItem, bItem, offerId } = await countered();
      await db.execute(change(bItem));
      const res = await act(a, offerId, "accept");
      expect(res.json()).toMatchObject({ code: "item_not_tradeable" });
      expect(await ownerOf(aItem)).toBe(a.session.userId);
      expect(await ownerOf(bItem)).not.toBe(a.session.userId);
      expect(await offerRow(offerId)).toMatchObject({ state: "cancelled", counter_open: false });
    }
  });

  it("refuses when a pickup code was issued for one of the items meanwhile", async () => {
    const { a, aItem, bItem, offerId } = await countered();
    await db.execute(sql`INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
      VALUES (${bItem}, 'whoever', 'AU', 'swap-shop', ${randomUUID()}, now() + interval '1 hour')`);
    expect((await act(a, offerId, "accept")).json()).toMatchObject({ code: "item_not_tradeable" });
    expect(await ownerOf(aItem)).toBe(a.session.userId);
    expect(await ownerOf(bItem)).not.toBe(a.session.userId);
  });

  it("refuses a countered swap whose counter row is gone (erasure)", async () => {
    const { a, aItem, offerId } = await countered();
    // As the erase function does: the app role cannot delete, the owner can.
    const owner = new Pool({ connectionString: process.env["DATABASE_OWNER_URL"] });
    try {
      await owner.query("DELETE FROM reward.trade_counter WHERE offer_id = $1", [offerId]);
    } finally {
      await owner.end();
    }
    expect((await act(a, offerId, "accept")).json()).toMatchObject({ code: "item_not_tradeable" });
    expect(await ownerOf(aItem)).toBe(a.session.userId);
    expect(await offerRow(offerId)).toMatchObject({ state: "cancelled" });
  });

  it("lets the sender decline or cancel, which frees the recipient's holding", async () => {
    for (const action of ["decline", "cancel"] as const) {
      const { a, b, aItem, bItem, offerId } = await countered();
      const res = await act(a, offerId, action);
      expect(res.json()).toMatchObject({ state: action === "decline" ? "declined" : "cancelled" });
      expect(await offerRow(offerId)).toMatchObject({ counter_open: false });
      expect(await ownerOf(aItem)).toBe(a.session.userId);
      expect(await ownerOf(bItem)).toBe(b.session.userId);
      // B's holding backs a new counter at once.
      const next = await offerSwap(a, b, await prizeFor(a));
      const again = await counter(b, next.json<{ offerId: string }>().offerId, bItem);
      expect(again.statusCode, again.body).toBe(200);
    }
  });

  it("expires a countered swap like an offered one, and closes its counter", async () => {
    const { a, offerId } = await countered();
    await db.execute(sql`UPDATE reward.trade_offer SET created_at = now() - interval '9 days',
      expires_at = now() - interval '1 day' WHERE id = ${offerId}`);
    const { offer } = await trail(a, offerId);
    expect(offer).toMatchObject({ state: "expired" });
    expect(offer?.audit.map((e) => e.event)).toEqual(["offered", "countered", "expired"]);
    expect(await offerRow(offerId)).toMatchObject({ state: "expired", counter_open: false });
  });
});
