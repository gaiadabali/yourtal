import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Pool } from "pg";
import { AvatarInboxService } from "../../avatar/inbox/avatar-inbox.service";
import { MemoryAvatarInboxStore } from "../../avatar/testing/memory-avatar-inbox-store";
import type { AvatarRecord } from "../../avatar/persistence/avatar.store";
import { notifyMember } from "../../offers/member-notice";
import { ClaimSentNotices, type ClaimSentEvent } from "./claim-sent-notices";

vi.mock("../../offers/member-notice", () => ({ notifyMember: vi.fn() }));
const notify = vi.mocked(notifyMember);

const AVATAR: AvatarRecord = {
  userId: "u1",
  region: "AU",
  name: "Brave Otter",
  phone: null,
  poBox: "PO Box 1",
  contactsProvider: "simulated",
  regenWindowStartedAt: null,
  regenCount: 0,
};

const event = (over: Partial<ClaimSentEvent> = {}): ClaimSentEvent => ({
  userId: "u1",
  region: "AU",
  businessId: "b1",
  holdingId: "h1",
  itemTitle: "Free coffee",
  method: "post",
  addressIsDemo: true,
  sentAt: new Date("2026-12-10T01:00:00Z"),
  ...over,
});

function setup(over: { inboxEnabled?: boolean; locale?: "en-AU" | "id-ID" } = {}) {
  const store = new MemoryAvatarInboxStore();
  const mail = vi.fn(() => Promise.resolve(true));
  const pool = { query: vi.fn(() => Promise.resolve({ rows: [{ display_name: "Bob's Cafe" }] })) };
  notify.mockResolvedValue({
    title: "Free coffee from Bob's Cafe was sent",
    body: "Open your wallet to confirm it arrived.",
    locale: over.locale ?? "en-AU",
    region: "AU",
    created: true,
  });
  const notices = new ClaimSentNotices({
    pool: pool as unknown as Pool,
    avatars: { find: () => Promise.resolve(AVATAR) },
    inbox: new AvatarInboxService(store),
    mailer: { send: mail },
    inboxEnabled: over.inboxEnabled ?? true,
  });
  return { notices, store, mail, pool };
}

beforeEach(() => notify.mockReset());

describe("ClaimSentNotices (WP4-T5, T7)", () => {
  it("always gives the in-app notice, keyed on the holding and the sent time", async () => {
    const { notices } = setup();
    await notices.notify(event());
    expect(notify).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        userId: "u1",
        category: "claim_sent",
        dedupeKey: `claim-sent:h1:${new Date("2026-12-10T01:00:00Z").getTime()}`,
        args: { item: "Free coffee", business: "Bob's Cafe", method: "post" },
      }),
    );
  });

  it("mails the avatar for an email claim, with the notice's words", async () => {
    const { notices, mail, store } = setup();
    await notices.notify(event({ method: "email", addressIsDemo: false }));
    expect(mail).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: "u1",
        businessName: "Bob's Cafe",
        subject: "Free coffee from Bob's Cafe was sent",
      }),
    );
    expect(store.rows).toEqual([]);
  });

  it("does not mail again for a notice it already wrote", async () => {
    const { notices, mail } = setup();
    notify.mockResolvedValue({
      title: "t",
      body: "b",
      locale: "en-AU",
      region: "AU",
      created: false,
    });
    await notices.notify(event({ method: "email", addressIsDemo: false }));
    expect(mail).not.toHaveBeenCalled();
  });

  it("writes one demo parcel for a post claim to a demo P.O. Box, once per holding", async () => {
    const { notices, store, mail } = setup();
    await notices.notify(event());
    await notices.notify(event());
    expect(store.rows).toHaveLength(1);
    expect(store.rows[0]).toMatchObject({
      userId: "u1",
      channel: "post",
      senderLabel: "Bob's Cafe",
      businessId: "b1",
      subject: "Parcel from Bob's Cafe: Free coffee",
      body: "Free coffee from Bob's Cafe was sent to your avatar's P.O. Box.",
      simulated: true,
      source: "handover",
    });
    expect(mail).not.toHaveBeenCalled();
  });

  it("writes the parcel in the member's language", async () => {
    const { notices, store } = setup({ locale: "id-ID" });
    await notices.notify(event());
    expect(store.rows[0]?.subject).toBe("Paket dari Bob's Cafe: Free coffee");
  });

  it("writes no parcel for a real P.O. Box, an email claim, or while the inbox is off", async () => {
    const real = setup();
    await real.notices.notify(event({ addressIsDemo: false }));
    expect(real.store.rows).toEqual([]);
    const email = setup();
    await email.notices.notify(event({ method: "email", addressIsDemo: false }));
    expect(email.store.rows).toEqual([]);
    const off = setup({ inboxEnabled: false });
    await off.notices.notify(event());
    expect(off.store.rows).toEqual([]);
  });

  it("never throws: the claim is already marked sent", async () => {
    const { notices, pool } = setup();
    pool.query.mockImplementation(() => Promise.reject(new Error("db down")));
    await expect(notices.notify(event())).resolves.toBeUndefined();
  });
});
