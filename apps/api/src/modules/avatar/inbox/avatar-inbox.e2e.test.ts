import type { NestFastifyApplication } from "@nestjs/platform-fastify";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  AVATAR_INBOX_PAGE_SIZE,
  avatarInboxForwardResultSchema,
  avatarInboxItemSchema,
  avatarInboxPageSchema,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarInboxPage } from "@yourtal/contracts/avatar/avatar-inbox";
import type { TestSession } from "../../../shared/testing/session-for";
import { bootApp, memberWithAvatar, seedItem } from "./avatar-inbox-e2e.helpers";

/** WP4-T2 end to end (AVATAR_INBOX on): real HTTP, Postgres, Cerbos and session cookies. */
let app: NestFastifyApplication;
let appPool: Pool;

beforeAll(async () => {
  app = await bootApp({ inbox: true });
  appPool = new Pool({
    connectionString: process.env["TEST_DATABASE_URL"] ?? process.env["DATABASE_URL"] ?? "",
  });
});
afterAll(async () => {
  await appPool.end();
  await app.close();
});

const inbox = (member: TestSession, query = "") =>
  app.inject({
    method: "GET",
    url: `/api/me/avatar/inbox${query}`,
    headers: { cookie: member.cookie },
  });

const act = (member: TestSession, id: string, verb: "read" | "discard" | "forward") =>
  app.inject({
    method: "POST",
    url: `/api/me/avatar/inbox/${id}/${verb}`,
    headers: { cookie: member.cookie },
  });

describe("the member's own inbox", () => {
  it("lists only the caller's items, newest first, with the unread count", async () => {
    const mine = await memberWithAvatar(app);
    const theirs = await memberWithAvatar(app);
    const first = await seedItem(app, mine, { body: "first", channel: "text" });
    const second = await seedItem(app, mine, { body: "second", channel: "post" });
    await seedItem(app, theirs, { body: "not for you" });

    const res = await inbox(mine);
    expect(res.statusCode, res.body).toBe(200);
    const page = avatarInboxPageSchema.parse(res.json());
    expect(page).toMatchObject({ available: true, nextCursor: null, unread: 2 });
    expect(page.items.map((i) => i.id)).toEqual([second, first]);
    expect(page.items[0]).toMatchObject({ simulated: true, state: "unread", channel: "post" });
    // Nothing about the member or their contacts, only the item.
    expect(res.body).not.toContain(mine.userId);
    expect(res.body).not.toContain(mine.email);
    expect(res.body).not.toContain("dedupe");
    expect((await inbox(theirs)).json<AvatarInboxPage>().items.map((i) => i.body)).toEqual([
      "not for you",
    ]);
  });

  it("pages through everything with an opaque cursor, with no repeats", async () => {
    const member = await memberWithAvatar(app);
    const total = AVATAR_INBOX_PAGE_SIZE + 7;
    const made: string[] = [];
    for (let n = 0; n < total; n += 1)
      made.push(await seedItem(app, member, { body: `m${String(n)}` }));

    const one = avatarInboxPageSchema.parse((await inbox(member)).json());
    expect(one.items).toHaveLength(AVATAR_INBOX_PAGE_SIZE);
    expect(one.unread).toBe(total);
    expect(one.nextCursor).not.toBeNull();
    const two = avatarInboxPageSchema.parse(
      (await inbox(member, `?cursor=${encodeURIComponent(one.nextCursor ?? "")}`)).json(),
    );
    expect(two.items).toHaveLength(7);
    expect(two.nextCursor).toBeNull();
    const ids = [...one.items, ...two.items].map((i) => i.id);
    expect(ids).toEqual([...made].reverse());
  });

  it("refuses a cursor it did not give out", async () => {
    const member = await memberWithAvatar(app);
    const res = await inbox(member, "?cursor=not-a-cursor");
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ code: "invalid_cursor" });
  });

  it("marks read, and reading again changes nothing", async () => {
    const member = await memberWithAvatar(app);
    const id = await seedItem(app, member);
    for (let again = 0; again < 2; again += 1) {
      const res = await act(member, id, "read");
      expect(res.statusCode, res.body).toBe(200);
      expect(avatarInboxItemSchema.parse(res.json())).toMatchObject({ id, state: "read" });
    }
    expect(avatarInboxPageSchema.parse((await inbox(member)).json()).unread).toBe(0);
  });

  it("discards, hides the item, and discarding again is the same", async () => {
    const member = await memberWithAvatar(app);
    const id = await seedItem(app, member);
    const keep = await seedItem(app, member, { body: "keep me" });
    for (let again = 0; again < 2; again += 1) {
      const res = await act(member, id, "discard");
      expect(res.statusCode, res.body).toBe(204);
    }
    const page = avatarInboxPageSchema.parse((await inbox(member)).json());
    expect(page.items.map((i) => i.id)).toEqual([keep]);
    expect(page.unread).toBe(1);
    // A discarded item is gone for read and forward.
    expect((await act(member, id, "read")).statusCode).toBe(404);
    expect((await act(member, id, "forward")).statusCode).toBe(404);
  });

  it("answers a demo item's forward with nothing_to_forward and leaves it as it was", async () => {
    const member = await memberWithAvatar(app);
    const id = await seedItem(app, member, { channel: "post", simulated: true });
    const res = await act(member, id, "forward");
    expect(res.statusCode, res.body).toBe(200);
    const result = avatarInboxForwardResultSchema.parse(res.json());
    expect(result).toMatchObject({ forwarded: false, reason: "demo_nothing_to_forward" });
    expect(result.item).toMatchObject({ id, state: "unread", simulated: true });
    expect(avatarInboxPageSchema.parse((await inbox(member)).json()).items[0]?.state).toBe(
      "unread",
    );
  });

  it("moves a real (non-demo) item to forward_requested, and asking again answers the same", async () => {
    const member = await memberWithAvatar(app);
    const id = await seedItem(app, member, { channel: "post", simulated: false });
    const first = avatarInboxForwardResultSchema.parse((await act(member, id, "forward")).json());
    expect(first).toMatchObject({ forwarded: true, reason: null });
    expect(first.item.state).toBe("forward_requested");
    const second = await act(member, id, "forward");
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual(first);
  });

  it("is a plain 404 for another member's item, on every route, and changes nothing", async () => {
    const owner = await memberWithAvatar(app);
    const intruder = await memberWithAvatar(app);
    const id = await seedItem(app, owner, { channel: "post", simulated: false });
    for (const verb of ["read", "discard", "forward"] as const) {
      const res = await act(intruder, id, verb);
      expect(res.statusCode, verb).toBe(404);
      expect(res.json()).toMatchObject({ code: "item_not_found" });
    }
    const item = avatarInboxPageSchema.parse((await inbox(owner)).json()).items[0];
    expect(item).toMatchObject({ id, state: "unread" });
  });

  it("is a 404, not a 500, for an id that is not a UUID or does not exist", async () => {
    const member = await memberWithAvatar(app);
    expect((await act(member, "not-a-uuid", "read")).statusCode).toBe(404);
    expect((await act(member, "00000000-0000-4000-8000-000000000000", "read")).statusCode).toBe(
      404,
    );
  });

  it("refuses a caller who is not signed in", async () => {
    const res = await app.inject({ method: "GET", url: "/api/me/avatar/inbox" });
    expect(res.statusCode).toBe(401);
    const post = await app.inject({
      method: "POST",
      url: "/api/me/avatar/inbox/00000000-0000-4000-8000-000000000000/read",
    });
    expect(post.statusCode).toBe(401);
  });
});

describe("the database's own walls", () => {
  it("hides one region's items from the other region's session (region_wall)", async () => {
    const member = await memberWithAvatar(app, "AU");
    const id = await seedItem(app, member);
    const client = await appPool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT set_config('yourtal.region', 'ID', true)");
      const wrongRegion = await client.query(
        "SELECT id FROM identity.avatar_inbox_item WHERE id = $1",
        [id],
      );
      expect(wrongRegion.rowCount).toBe(0);
      await client.query("SELECT set_config('yourtal.region', 'AU', true)");
      const rightRegion = await client.query(
        "SELECT id FROM identity.avatar_inbox_item WHERE id = $1",
        [id],
      );
      expect(rightRegion.rowCount).toBe(1);
      await client.query("ROLLBACK");
    } finally {
      client.release();
    }
  });

  it("writes nothing twice for a repeated dedupe key", async () => {
    const member = await memberWithAvatar(app);
    const first = await seedItem(app, member, { dedupeKey: "parcel:abc" });
    const again = await seedItem(app, member, { dedupeKey: "parcel:abc", body: "changed" });
    expect(again).toBe(first);
    expect(avatarInboxPageSchema.parse((await inbox(member)).json()).items).toHaveLength(1);
  });
});
