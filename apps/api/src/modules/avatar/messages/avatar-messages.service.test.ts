import { describe, expect, it, vi } from "vitest";
import type { AvatarMessageTarget } from "@yourtal/contracts/avatar/avatar-inbox";
import { AvatarInboxService } from "../inbox/avatar-inbox.service";
import { MemoryAvatarInboxStore } from "../testing/memory-avatar-inbox-store";
import type { AvatarRecord } from "../persistence/avatar.store";
import { AvatarMessageError, AvatarMessages } from "./avatar-messages.service";
import type {
  AvatarMessageStore,
  NewMessage,
  Reservation,
  ResolvedTarget,
} from "./avatar-messages.store";

const BIZ = "b-1";
const MEMBER = "u-member";
const ENTRY = "11111111-1111-4111-8111-111111111111";

const avatarRecord = (over: Partial<AvatarRecord> = {}): AvatarRecord => ({
  userId: MEMBER,
  region: "AU",
  name: "Brave Otter",
  phone: "+61491570110",
  poBox: "PO Box 1",
  contactsProvider: "simulated",
  regenWindowStartedAt: null,
  regenCount: 0,
  ...over,
});

function setup(
  over: {
    target?: ResolvedTarget | null;
    reservation?: Reservation;
    avatar?: AvatarRecord | null;
    mailbox?: string | null;
    mailOk?: boolean;
  } = {},
) {
  const reserved: NewMessage[] = [];
  const released: string[] = [];
  const store: AvatarMessageStore = {
    resolveTarget: vi.fn((_b: string, _t: AvatarMessageTarget) =>
      Promise.resolve(
        over.target === undefined
          ? { kind: "entry" as const, id: ENTRY, userId: MEMBER, region: "AU" as const }
          : over.target,
      ),
    ),
    businessName: vi.fn(() => Promise.resolve("Bob's Pizza")),
    reserve: vi.fn((m: NewMessage) => {
      reserved.push(m);
      return Promise.resolve(
        over.reservation ?? {
          ok: true as const,
          id: "msg-1",
          sentAt: new Date("2026-12-10T01:00:00Z"),
        },
      );
    }),
    release: vi.fn((id: string) => {
      released.push(id);
      return Promise.resolve();
    }),
  };
  const inboxStore = new MemoryAvatarInboxStore();
  const mail = vi.fn(() => Promise.resolve(over.mailOk ?? true));
  const service = new AvatarMessages({
    store,
    avatars: {
      find: () => Promise.resolve(over.avatar === undefined ? avatarRecord() : over.avatar),
      emailOf: () =>
        Promise.resolve(over.mailbox === undefined ? "bo@spambank.test" : over.mailbox),
    },
    inbox: new AvatarInboxService(inboxStore),
    mailer: { send: mail },
  });
  return { service, store, inboxStore, mail, reserved, released };
}

const send = (service: AvatarMessages, channel: "email" | "text" | "post" = "text") =>
  service.send(BIZ, "actor-1", {
    target: { entryId: ENTRY },
    channel,
    subject: "About your entry",
    body: "Your prize is ready.",
  });

const codeOf = async (promise: Promise<unknown>): Promise<string | null> => {
  try {
    await promise;
    return null;
  } catch (error) {
    return error instanceof AvatarMessageError ? error.code : "other";
  }
};

describe("AvatarMessages.send", () => {
  it("is target_not_found for a target that is not the business's, before anything else", async () => {
    const { service, reserved, mail } = setup({ target: null });
    expect(await codeOf(send(service))).toBe("target_not_found");
    expect(reserved).toEqual([]);
    expect(mail).not.toHaveBeenCalled();
  });

  it("writes a text as a demo business item, keyed on the message, and answers no contact", async () => {
    const { service, inboxStore } = setup();
    const sent = await send(service, "text");
    expect(sent).toEqual({
      id: "msg-1",
      channel: "text",
      state: "recorded",
      demo: true,
      sentAt: "2026-12-10T01:00:00.000Z",
    });
    expect(inboxStore.rows).toHaveLength(1);
    expect(inboxStore.rows[0]).toMatchObject({
      userId: MEMBER,
      channel: "text",
      senderLabel: "Bob's Pizza",
      businessId: BIZ,
      subject: "About your entry",
      simulated: true,
      source: "business",
    });
    expect(JSON.stringify(sent)).not.toContain(MEMBER);
  });

  it("is a demo item whenever the provider is not on the real list (fails closed)", async () => {
    const { service, inboxStore } = setup({
      avatar: avatarRecord({ contactsProvider: "mystery" }),
    });
    await send(service, "post");
    expect(inboxStore.rows[0]?.simulated).toBe(true);
  });

  it("mails an email through the avatar mailer and writes no inbox item", async () => {
    const { service, inboxStore, mail } = setup();
    const sent = await send(service, "email");
    expect(sent).toMatchObject({ channel: "email", state: "sent", demo: false });
    expect(mail).toHaveBeenCalledWith(
      expect.objectContaining({
        userId: MEMBER,
        businessName: "Bob's Pizza",
        dedupeKey: "avatar-message:msg-1",
        category: "avatar_message",
      }),
    );
    expect(inboxStore.rows).toEqual([]);
  });

  it("is avatar_unreachable with nothing recorded when the slot is missing", async () => {
    for (const [channel, setupOver] of [
      ["email", { mailbox: null }],
      ["text", { avatar: avatarRecord({ phone: null }) }],
      ["post", { avatar: avatarRecord({ poBox: null }) }],
      ["text", { avatar: null }],
    ] as const) {
      const { service, reserved, inboxStore } = setup(setupOver);
      expect(await codeOf(send(service, channel))).toBe("avatar_unreachable");
      expect(reserved).toEqual([]);
      expect(inboxStore.rows).toEqual([]);
    }
  });

  it("maps the two limits to their codes", async () => {
    expect(
      await codeOf(
        send(setup({ reservation: { ok: false, reason: "already_sent_today" } }).service),
      ),
    ).toBe("message_already_sent_today");
    expect(
      await codeOf(
        send(setup({ reservation: { ok: false, reason: "business_daily_limit" } }).service),
      ),
    ).toBe("business_daily_limit");
  });

  it("takes the record back when the mail could not be sent", async () => {
    const { service, released } = setup({ mailOk: false });
    expect(await codeOf(send(service, "email"))).toBe("avatar_unreachable");
    expect(released).toEqual(["msg-1"]);
  });
});
