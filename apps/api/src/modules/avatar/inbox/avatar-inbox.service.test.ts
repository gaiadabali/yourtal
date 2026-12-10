import { describe, expect, it } from "vitest";
import { AVATAR_INBOX_PAGE_SIZE } from "@yourtal/contracts/avatar/avatar-inbox";
import { MemoryAvatarInboxStore } from "../testing/memory-avatar-inbox-store";
import { InvalidInboxCursorError } from "./avatar-inbox.cursor";
import { AvatarInboxService } from "./avatar-inbox.service";
import type { CreateInboxItemInput } from "./avatar-inbox.service";

const ME = "u-me";
const OTHER = "u-other";

function setup() {
  const store = new MemoryAvatarInboxStore();
  return { store, service: new AvatarInboxService(store) };
}

const item = (over: Partial<CreateInboxItemInput> = {}): CreateInboxItemInput => ({
  userId: ME,
  region: "AU",
  channel: "text",
  senderLabel: "Demo Cafe",
  body: "Your free coffee is ready.",
  simulated: true,
  source: "staff_tool",
  ...over,
});

describe("AvatarInboxService.create", () => {
  it("writes an unread item with no subject unless given one", async () => {
    const { service } = setup();
    const { item: made, created } = await service.create(item());
    expect(created).toBe(true);
    expect(made).toMatchObject({
      channel: "text",
      senderLabel: "Demo Cafe",
      subject: "",
      simulated: true,
      source: "staff_tool",
      state: "unread",
    });
    expect(Object.keys(made).sort()).toEqual(
      [
        "body",
        "channel",
        "createdAt",
        "id",
        "senderLabel",
        "simulated",
        "source",
        "state",
        "subject",
      ].sort(),
    );
  });

  it("writes nothing for a repeated dedupe key and returns the first item", async () => {
    const { service, store } = setup();
    const first = await service.create(item({ dedupeKey: "parcel:1", body: "first" }));
    const again = await service.create(item({ dedupeKey: "parcel:1", body: "second" }));
    expect(again.created).toBe(false);
    expect(again.item).toEqual(first.item);
    expect(store.rows).toHaveLength(1);
    // The same key for another member is another item.
    const other = await service.create(item({ userId: OTHER, dedupeKey: "parcel:1" }));
    expect(other.created).toBe(true);
  });

  it.each([
    ["an empty body", { body: "" }],
    ["a body over 2,000 characters", { body: "x".repeat(2001) }],
    ["a blank sender", { senderLabel: "   " }],
    ["a long subject", { subject: "s".repeat(201) }],
    ["an empty dedupe key", { dedupeKey: "" }],
    ["an unknown channel", { channel: "fax" as never }],
  ])("refuses %s", async (_name, over) => {
    const { service } = setup();
    await expect(service.create(item(over))).rejects.toThrow(RangeError);
  });
});

describe("AvatarInboxService.list", () => {
  it("pages newest first by (created_at, id) with an opaque cursor and no repeats", async () => {
    const { service, store } = setup();
    const total = AVATAR_INBOX_PAGE_SIZE * 2 + 5;
    for (let n = 0; n < total; n += 1) await service.create(item({ body: `m${String(n)}` }));
    // Two items in the same instant must still page in a stable order.
    const tied = store.rows[3];
    const twin = store.rows[4];
    if (tied === undefined || twin === undefined) throw new Error("seed");
    store.rows[4] = { ...twin, createdAt: tied.createdAt, createdKey: tied.createdKey };

    const seen: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const page = await service.list(ME, cursor);
      expect(page.available).toBe(true);
      expect(page.items.length).toBeLessThanOrEqual(AVATAR_INBOX_PAGE_SIZE);
      seen.push(...page.items.map((i) => i.id));
      cursor = page.nextCursor ?? undefined;
      pages += 1;
    } while (cursor !== undefined);

    expect(pages).toBe(3);
    expect(seen).toHaveLength(total);
    expect(new Set(seen).size).toBe(total);
    const first = await service.list(ME);
    expect(first.items[0]?.body).toBe(`m${String(total - 1)}`);
  });

  it("has no next cursor when the items fit on one page", async () => {
    const { service } = setup();
    await service.create(item());
    expect((await service.list(ME)).nextCursor).toBeNull();
    expect((await service.list("nobody")).items).toEqual([]);
  });

  it("never lists another member's items, or discarded ones, and counts only unread", async () => {
    const { service } = setup();
    const a = await service.create(item({ body: "a" }));
    const b = await service.create(item({ body: "b" }));
    await service.create(item({ body: "c" }));
    await service.create(item({ userId: OTHER, body: "theirs" }));
    await service.markRead(ME, a.item.id);
    await service.discard(ME, b.item.id);
    const page = await service.list(ME);
    expect(page.items.map((i) => i.body)).toEqual(["c", "a"]);
    expect(page.unread).toBe(1);
  });

  it("refuses a cursor it did not give out", async () => {
    const { service } = setup();
    await expect(service.list(ME, "garbage")).rejects.toThrow(InvalidInboxCursorError);
  });
});

describe("AvatarInboxService.markRead, discard, forward", () => {
  it("marks read once and answers the same item again", async () => {
    const { service } = setup();
    const { item: made } = await service.create(item());
    expect((await service.markRead(ME, made.id))?.state).toBe("read");
    expect((await service.markRead(ME, made.id))?.state).toBe("read");
  });

  it("treats another member's id and a missing id as not found, and a discarded item too", async () => {
    const { service } = setup();
    const { item: made } = await service.create(item());
    expect(await service.markRead(OTHER, made.id)).toBeNull();
    expect(await service.discard(OTHER, made.id)).toBe(false);
    expect(await service.forward(OTHER, made.id)).toBeNull();
    expect(await service.markRead(ME, "00000000-0000-4000-8000-000000000000")).toBeNull();
    // Another member's call changed nothing.
    expect((await service.list(ME)).items[0]?.state).toBe("unread");
    expect(await service.discard(ME, made.id)).toBe(true);
    expect(await service.markRead(ME, made.id)).toBeNull();
    expect(await service.forward(ME, made.id)).toBeNull();
  });

  it("discards idempotently", async () => {
    const { service } = setup();
    const { item: made } = await service.create(item());
    expect(await service.discard(ME, made.id)).toBe(true);
    expect(await service.discard(ME, made.id)).toBe(true);
    expect((await service.list(ME)).items).toEqual([]);
  });

  it("will not forward a demo item, and leaves it as it was", async () => {
    const { service } = setup();
    const { item: made } = await service.create(item({ channel: "post", simulated: true }));
    const result = await service.forward(ME, made.id);
    expect(result).toEqual({ forwarded: false, reason: "demo_nothing_to_forward", item: made });
    expect((await service.list(ME)).items[0]?.state).toBe("unread");
  });

  it("moves a real item to forward_requested, and asking again answers the same", async () => {
    const { service } = setup();
    const { item: made } = await service.create(
      item({ channel: "post", simulated: false, source: "vendor" }),
    );
    const first = await service.forward(ME, made.id);
    expect(first).toMatchObject({ forwarded: true, reason: null });
    expect(first?.item.state).toBe("forward_requested");
    const second = await service.forward(ME, made.id);
    expect(second).toEqual(first);
    // Reading it afterwards does not undo the request.
    expect((await service.markRead(ME, made.id))?.state).toBe("forward_requested");
  });
});
