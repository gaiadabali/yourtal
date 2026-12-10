import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  counterPickupResultSchema,
  holdingPickupCodeSchema,
} from "@yourtal/contracts/reward/holding-handover";
import { walletHoldingsSchema } from "@yourtal/contracts/reward/wallet-holdings";
import { sessionFor } from "../../../shared/testing/session-for";
import {
  HOUR,
  bootApp,
  business,
  campaignWithLines,
  db,
  key,
  pairedDevice,
  revokeDevice,
  seedHolding,
  type Business,
} from "./handover-e2e.helpers";

/**
 * WP3-T4 end to end over HTTP and Postgres (REWARD_HANDOVERS on): a member makes a pickup code,
 * the paired device of the item's own business looks it up and captures it, and the counter
 * learns the item and the avatar's name only.
 */
let app: NestFastifyApplication;
beforeAll(async () => {
  app = await bootApp(true);
});
afterAll(async () => {
  await app.close();
});

const sha = (code: string) => createHash("sha256").update(code).digest("hex");

async function setup(
  methods: readonly string[] = ["counter"],
  kind: "freebie" | "prize" = "freebie",
) {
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
  const device = await pairedDevice(shop.businessId);
  return { shop, member, holdingId, device, campaignId };
}

const asMember = (cookie: string) => ({ cookie });
const asDevice = (secret: string, withKey = false) => ({
  authorization: `Bearer ${secret}`,
  ...(withKey ? key() : {}),
});

async function pickup(cookie: string, holdingId: string) {
  return app.inject({
    method: "POST",
    url: `/api/wallet/holdings/${holdingId}/pickup`,
    headers: asMember(cookie),
  });
}

const lookup = (secret: string, code: string) =>
  app.inject({
    method: "POST",
    url: "/api/counter/pickups/lookup",
    headers: asDevice(secret),
    payload: { code },
  });
const capture = (secret: string, code: string, headers = key()) =>
  app.inject({
    method: "POST",
    url: "/api/counter/pickups/capture",
    headers: { authorization: `Bearer ${secret}`, ...headers },
    payload: { code },
  });

describe("pickup code to capture", () => {
  it("makes a 10 character code once, stores only its hash, and the counter sees the item and the avatar name", async () => {
    const { member, holdingId, device } = await setup();
    const made = await pickup(member.cookie, holdingId);
    expect(made.statusCode, made.body).toBe(201);
    const issued = holdingPickupCodeSchema.parse(made.json());
    expect(issued.code).toMatch(/^[A-HJ-NP-Z2-9]{10}$/);
    expect(new Date(issued.expiresAt).getTime() - Date.now()).toBeLessThanOrEqual(15 * 60_000);

    const stored = await db.execute<{ code_hash: string }>(
      sql`SELECT code_hash FROM reward.holding_pickup WHERE holding_id = ${holdingId}`,
    );
    expect(stored.rows).toEqual([{ code_hash: sha(issued.code) }]);

    const avatar = await app.inject({
      method: "GET",
      url: "/api/avatar/me",
      headers: asMember(member.cookie),
    });
    const avatarName = avatar.json<{ name: string }>().name;

    const looked = await lookup(device.secret, issued.code.toLowerCase());
    expect(looked.statusCode, looked.body).toBe(200);
    const preview = counterPickupResultSchema.strict().parse(looked.json());
    expect(preview).toMatchObject({
      itemTitle: "Free coffee",
      itemKind: "freebie",
      quantity: 1,
      avatarName,
      state: "issued",
    });
    expect(looked.body).not.toContain(member.userId);
    expect(looked.body).not.toContain(member.email);
    const still = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(still.rows[0]?.state).toBe("ready");
  });

  it("captures once: the freebie is used, a replay answers the same and writes nothing more", async () => {
    const { member, holdingId, device } = await setup();
    const { code } = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    const first = key();
    const captured = await capture(device.secret, code, first);
    expect(captured.statusCode, captured.body).toBe(200);
    expect(captured.json()).toMatchObject({ state: "captured", itemKind: "freebie" });

    const sameKey = await capture(device.secret, code, first);
    const newKey = await capture(device.secret, code);
    expect(sameKey.json()).toEqual(captured.json());
    expect(newKey.statusCode).toBe(200);
    expect(newKey.json()).toEqual(captured.json());

    const held = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(held.rows[0]?.state).toBe("used");
    const events = await db.execute<{ event: string; external_ref: string }>(
      sql`SELECT event, external_ref FROM reward.holding_event WHERE holding_id = ${holdingId}`,
    );
    expect(events.rows).toEqual([{ event: "used", external_ref: `used:${holdingId}` }]);
    const row = await db.execute<{ state: string; device_id: string | null }>(
      sql`SELECT state, device_id FROM reward.holding_pickup WHERE holding_id = ${holdingId}`,
    );
    expect(row.rows).toEqual([{ state: "captured", device_id: device.id }]);
    // Used up: no new code for it.
    expect((await pickup(member.cookie, holdingId)).json()).toMatchObject({
      code: "holding_not_open",
    });
  });

  it("marks a prize received through the counter, as the vault does", async () => {
    const { member, holdingId, device } = await setup(["counter"], "prize");
    const { code } = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    expect((await capture(device.secret, code)).statusCode).toBe(200);
    const row = await db.execute<{ state: string; claim_step: string }>(
      sql`SELECT state, claim_step FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(row.rows[0]).toEqual({ state: "used", claim_step: "received" });
    const events = await db.execute<{ event: string; external_ref: string }>(
      sql`SELECT event, external_ref FROM reward.holding_event WHERE holding_id = ${holdingId}`,
    );
    expect(events.rows).toEqual([
      { event: "claimed", external_ref: `prize-received:${holdingId}` },
    ]);
  });

  it("refuses a second code on an item that is already used, and a replaced code", async () => {
    const { member, holdingId, device } = await setup();
    const first = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    const second = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    // Asking again cancelled the first code.
    expect((await lookup(device.secret, first.code)).statusCode).toBe(409);
    expect((await capture(device.secret, first.code)).json()).toMatchObject({
      code: "pickup_not_open",
    });
    expect((await capture(device.secret, second.code)).statusCode).toBe(200);
    // A different code for the same item, made by some other path, never captures it again.
    const stray = "ABCDEFGH23";
    await db.execute(sql`
      INSERT INTO reward.holding_pickup (holding_id, user_id, region, business_id, code_hash, expires_at)
      SELECT id, user_id, region, business_id, ${sha(stray)}, now() + interval '10 minutes'
        FROM reward.holding WHERE id = ${holdingId}`);
    const again = await capture(device.secret, stray);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toMatchObject({ code: "pickup_not_open" });
    const events = await db.execute(
      sql`SELECT 1 FROM reward.holding_event WHERE holding_id = ${holdingId}`,
    );
    expect(events.rows).toHaveLength(1);
  });

  it("refuses an expired code with 410", async () => {
    const { member, holdingId, device } = await setup();
    const { code } = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    await db.execute(
      sql`UPDATE reward.holding_pickup SET expires_at = now() - interval '1 minute' WHERE holding_id = ${holdingId}`,
    );
    const looked = await lookup(device.secret, code);
    expect(looked.statusCode).toBe(410);
    expect(looked.json()).toMatchObject({ code: "pickup_expired" });
    expect((await capture(device.secret, code)).statusCode).toBe(410);
    const held = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(held.rows[0]?.state).toBe("ready");
  });
});

describe("who may use a code", () => {
  it("answers another business's device exactly like an unknown code", async () => {
    const { member, holdingId } = await setup();
    const { code } = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    const other: Business = await business(app);
    const stranger = await pairedDevice(other.businessId);
    const wrong = await lookup(stranger.secret, code);
    const unknown = await lookup(stranger.secret, "ZZZZZZZZZZ");
    expect(wrong.statusCode).toBe(404);
    expect(wrong.json()).toEqual(unknown.json());
    expect(wrong.json()).toMatchObject({ code: "pickup_not_found" });
    expect((await capture(stranger.secret, code)).statusCode).toBe(404);
    const held = await db.execute<{ state: string }>(
      sql`SELECT state FROM reward.holding WHERE id = ${holdingId}`,
    );
    expect(held.rows[0]?.state).toBe("ready");
  });

  it("refuses a caller with no device credential, a member session, and a revoked device", async () => {
    const { member, holdingId, device, shop } = await setup();
    const { code } = holdingPickupCodeSchema.parse((await pickup(member.cookie, holdingId)).json());
    const bare = await app.inject({
      method: "POST",
      url: "/api/counter/pickups/lookup",
      payload: { code },
    });
    expect(bare.statusCode).toBe(401);
    const asPerson = await app.inject({
      method: "POST",
      url: "/api/counter/pickups/lookup",
      headers: { cookie: shop.owner.cookie },
      payload: { code },
    });
    expect(asPerson.statusCode).toBe(401);
    const unpaired = await app.inject({
      method: "POST",
      url: "/api/counter/pickups/capture",
      headers: { authorization: "Bearer not-a-device-secret", ...key() },
      payload: { code },
    });
    expect(unpaired.statusCode).toBe(401);
    await revokeDevice(device.id, shop.businessId);
    expect((await lookup(device.secret, code)).statusCode).toBe(401);
  });

  it("only the owner can make a code, and only for a ready item the business allows at the counter", async () => {
    const { member, holdingId } = await setup(["post", "email"]);
    const notAllowed = await pickup(member.cookie, holdingId);
    expect(notAllowed.statusCode).toBe(409);
    expect(notAllowed.json()).toMatchObject({ code: "method_not_allowed" });

    const counter = await setup();
    const someoneElse = await sessionFor(app, { jurisdiction: "AU" });
    const stolen = await pickup(someoneElse.cookie, counter.holdingId);
    expect(stolen.statusCode).toBe(404);
    expect(stolen.json()).toMatchObject({ code: "holding_not_found" });
    const anonymous = await app.inject({
      method: "POST",
      url: `/api/wallet/holdings/${counter.holdingId}/pickup`,
    });
    expect([401, 403]).toContain(anonymous.statusCode);

    const lapsed = await seedHolding({
      userId: counter.member.userId,
      businessId: counter.shop.businessId,
      kind: "freebie",
      expiresAt: new Date(Date.now() - HOUR),
    });
    expect((await pickup(counter.member.cookie, lapsed)).json()).toMatchObject({
      code: "holding_not_open",
    });
  });

  it("shows the ways and the claim on the member's holdings", async () => {
    const { member, holdingId } = await setup(["counter", "email"]);
    const res = await app.inject({
      method: "GET",
      url: "/api/wallet/holdings",
      headers: asMember(member.cookie),
    });
    expect(res.statusCode, res.body).toBe(200);
    const held = walletHoldingsSchema.parse(res.json());
    const item = held.freebies.find((h) => h.holdingId === holdingId);
    expect(item?.handover).toEqual({ methods: ["counter", "email"], claim: null });
  });
});

describe("rate limits", () => {
  it("refuses a flood of captures from one address (60 a minute)", async () => {
    const { device } = await setup();
    let refused = 0;
    for (let i = 0; i < 70; i += 1) {
      const res = await capture(device.secret, `NOPE${String(i).padStart(6, "0")}`.slice(0, 10));
      if (res.statusCode === 429) refused += 1;
      else expect(res.statusCode).toBe(404);
    }
    expect(refused).toBeGreaterThan(0);
  });
});
