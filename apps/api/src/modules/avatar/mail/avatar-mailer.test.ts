import { err, ok } from "neverthrow";
import { describe, expect, it, vi } from "vitest";
import type { EmailMessage } from "@yourtal/drivers/email";
import { AvatarMailer, senderLabelOf } from "./avatar-mailer";

const SPAMBANK = "braveotter@spambank.example.test";
const REAL = "jane.citizen@gmail.example.test";

function setup(over: { mailbox?: string | null; enabled?: boolean; fail?: boolean } = {}) {
  const sent: EmailMessage[] = [];
  const email = {
    send: vi.fn((message: EmailMessage) => {
      sent.push(message);
      return Promise.resolve(
        over.fail === true
          ? err({
              kind: "timeout" as const,
              boundary: "email",
              detail: "x",
              mayHaveSucceeded: true,
            })
          : ok({ id: "sim_1", route: "simulated" as const }),
      );
    }),
  };
  // The only address source: the avatar's own mailbox. The member's real address is not offered.
  const mailbox = over.mailbox === undefined ? SPAMBANK : over.mailbox;
  const avatars = { emailOf: vi.fn(() => Promise.resolve(mailbox)) };
  const mailer = new AvatarMailer({ email, avatars, enabled: over.enabled ?? true });
  return { mailer, sent, email, avatars };
}

const input = {
  userId: "u1",
  region: "AU" as const,
  businessName: "Bob's Pizza",
  subject: "You won a prize",
  body: "Collect it in your wallet.",
  dedupeKey: "competition-won:c1",
};

describe("AvatarMailer", () => {
  it("mails the avatar's Spambank address, never the member's real one", async () => {
    const { mailer, sent, avatars } = setup();
    expect(await mailer.send(input)).toBe(true);
    expect(avatars.emailOf).toHaveBeenCalledWith("u1");
    expect(sent).toHaveLength(1);
    expect(sent[0]?.to).toBe(SPAMBANK);
    expect(JSON.stringify(sent[0])).not.toContain(REAL);
  });

  it("labels the sender '<Business> via YourTal' and keys the send by the event", async () => {
    const { mailer, sent } = setup();
    await mailer.send(input);
    expect(sent[0]).toMatchObject({
      idempotencyKey: "competition-won:c1",
      category: "avatar_notice",
      region: "AU",
      subject: "Bob's Pizza via YourTal: You won a prize",
      metadata: { fromName: "Bob's Pizza via YourTal" },
    });
    expect(sent[0]?.body.split("\n")[0]).toBe("From Bob's Pizza via YourTal");
    expect(sent[0]?.body).toContain("Collect it in your wallet.");
  });

  it("keeps line breaks out of the subject and the label", async () => {
    const { mailer, sent } = setup();
    await mailer.send({ ...input, businessName: "Bob\r\nBcc: x", subject: "Hi\nthere" });
    expect(sent[0]?.subject).toBe("Bob Bcc: x via YourTal: Hi there");
    expect(senderLabelOf("")).toBe("A business via YourTal");
  });

  it("sends nothing without an active mailbox", async () => {
    const { mailer, email } = setup({ mailbox: null });
    expect(await mailer.send(input)).toBe(false);
    expect(email.send).not.toHaveBeenCalled();
  });

  it("sends nothing while AVATAR_INBOX is off", async () => {
    const { mailer, email, avatars } = setup({ enabled: false });
    expect(await mailer.send(input)).toBe(false);
    expect(avatars.emailOf).not.toHaveBeenCalled();
    expect(email.send).not.toHaveBeenCalled();
  });

  it("answers false when the driver refuses, and never throws", async () => {
    expect(await setup({ fail: true }).mailer.send(input)).toBe(false);
    const broken = new AvatarMailer({
      email: { send: () => Promise.reject(new Error("down")) },
      avatars: { emailOf: () => Promise.resolve(SPAMBANK) },
      enabled: true,
    });
    expect(await broken.send(input)).toBe(false);
  });

  it("uses the business-message category when asked", async () => {
    const { mailer, sent } = setup();
    await mailer.send({ ...input, category: "avatar_message" });
    expect(sent[0]?.category).toBe("avatar_message");
  });
});
