import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import {
  AVATAR_MESSAGE_BODY_MAX,
  type AvatarMessageSent,
} from "@yourtal/contracts/avatar/avatar-inbox";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import messageEn from "@/messages/en-AU/studioAvatarMessage.json";
import messageId from "@/messages/id-ID/studioAvatarMessage.json";
import { sendAvatarMessageAction } from "./avatar-message-actions";
import { AvatarMessageButton, type AvatarMessageButtonProps } from "./avatar-message-button";
import { BODY_MAX } from "./avatar-message-limits";

vi.mock("./avatar-message-actions", () => ({ sendAvatarMessageAction: vi.fn() }));
const send = vi.mocked(sendAvatarMessageAction);

const BUSINESS = "b0000000-0000-4000-8000-000000000001";
const ENTRY = "e0000000-0000-4000-8000-000000000001";

function Intl({ locale, children }: { locale: "en-AU" | "id-ID"; children: ReactNode }) {
  const en = locale === "en-AU";
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ studioAvatarMessage: en ? messageEn : messageId, demo: en ? demoEn : demoId }}
    >
      {children}
    </NextIntlClientProvider>
  );
}

function mount(props: Partial<AvatarMessageButtonProps> = {}, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <Intl locale={locale}>
      <AvatarMessageButton
        available
        businessId={BUSINESS}
        target={{ entryId: ENTRY }}
        avatarName="Brave Otter"
        {...props}
      />
    </Intl>,
  );
}

function sent(overrides: Partial<AvatarMessageSent> = {}): AvatarMessageSent {
  return {
    id: "a0000000-0000-4000-8000-000000000001",
    channel: "email",
    state: "sent",
    demo: false,
    sentAt: "2026-12-10T01:00:00.000Z",
    ...overrides,
  };
}

/** Opens the dialog (the real one arrives through `next/dynamic`, hence the `find`). */
async function open(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: "Message avatar: Brave Otter" }));
  return screen.findByRole("dialog");
}

async function fill(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByLabelText("Subject"), "Your prize");
  await user.type(screen.getByLabelText("Message"), "It ships on Friday.");
}

beforeEach(() => send.mockReset());

describe("the contract's limits", () => {
  it("match the copies the dialog keeps so zod stays out of the client bundle", () => {
    expect(BODY_MAX).toBe(AVATAR_MESSAGE_BODY_MAX);
  });
});

describe("AvatarMessageButton visibility", () => {
  it("renders nothing while messaging is off, not a dead control", () => {
    const { container } = mount({ available: false });
    expect(container).toBeEmptyDOMElement();
  });

  it("shows the button, named for the avatar, while messaging is on", () => {
    mount();
    expect(screen.getByRole("button", { name: "Message avatar: Brave Otter" })).toBeEnabled();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("AvatarMessageDialog", () => {
  it("explains it is for the entry, prize or handover only, and shows the avatar alone", async () => {
    const user = userEvent.setup();
    mount();
    const dialog = await open(user);
    expect(dialog).toHaveTextContent(/about the entry, prize or handover only/i);
    expect(dialog).toHaveTextContent(/not for marketing/i);
    expect(dialog).toHaveTextContent("A message for Brave Otter.");
    expect(dialog.textContent).not.toMatch(/@|\+\d/);
    expect(screen.getByRole("radio", { name: "Email", checked: true })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Text" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Post" })).toBeInTheDocument();
  });

  it("keeps send off until there is a subject and a message, and counts the characters", async () => {
    const user = userEvent.setup();
    mount();
    await open(user);
    const sendButton = await screen.findByRole("button", { name: "Send message" });
    expect(sendButton).toBeDisabled();
    expect(screen.getByText("0 of 1000 characters")).toBeInTheDocument();
    await fill(user);
    expect(screen.getByText("19 of 1000 characters")).toBeInTheDocument();
    expect(sendButton).toBeEnabled();
    expect(screen.getByLabelText("Message")).toHaveAttribute("maxlength", "1000");
  });

  it("posts the target, the chosen channel and the trimmed text, then says it was sent", async () => {
    const user = userEvent.setup();
    send.mockResolvedValue({ ok: true, value: sent({ channel: "text", demo: false }) });
    mount({ target: { claimId: ENTRY } });
    await open(user);
    await fill(user);
    await user.click(screen.getByRole("radio", { name: "Text" }));
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(send).toHaveBeenCalledWith(BUSINESS, {
      target: { claimId: ENTRY },
      channel: "text",
      subject: "Your prize",
      body: "It ships on Friday.",
    });
    expect(await screen.findByText("Message sent")).toBeInTheDocument();
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("adds a plain Demo note when the answer says it reached a demo number or box", async () => {
    const user = userEvent.setup();
    send.mockResolvedValue({ ok: true, value: sent({ channel: "post", demo: true }) });
    mount();
    await open(user);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByText("Message sent")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText(/demo number or P\.O\. Box, not a real phone or address/),
    ).toBeVisible();
  });

  it.each([
    ["message_already_sent_today", /already messaged this avatar about this today/, true],
    ["avatar_unreachable", /can't receive that kind of message/, false],
    ["business_daily_limit", /reached its daily limit of messages/, true],
    ["feature_off", /isn't switched on yet/, true],
    ["target_not_found", /couldn't find this entry or handover/, true],
    ["http_500", /Something went wrong/, false],
  ])("shows a clear line for %s", async (code, line, locksSending) => {
    const user = userEvent.setup();
    send.mockResolvedValue({ ok: false, code });
    mount();
    await open(user);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(line);
    expect(screen.getByRole("button", { name: "Send message" }).hasAttribute("disabled")).toBe(
      locksSending,
    );
    // The text is kept so nothing the person wrote is lost.
    expect(screen.getByLabelText("Subject")).toHaveValue("Your prize");
  });

  it("clears 'can't receive this' when another channel is picked, so it can be tried again", async () => {
    const user = userEvent.setup();
    send.mockResolvedValueOnce({ ok: false, code: "avatar_unreachable" });
    mount();
    await open(user);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Send message" }));
    expect(await screen.findByRole("alert")).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "Post" }));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("starts clean when reopened after a close", async () => {
    const user = userEvent.setup();
    mount();
    await open(user);
    await fill(user);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await open(user);
    expect(await screen.findByLabelText("Subject")).toHaveValue("");
  });

  it("reads in Bahasa Indonesia", async () => {
    const user = userEvent.setup();
    mount({}, "id-ID");
    await user.click(screen.getByRole("button", { name: "Kirim pesan ke avatar: Brave Otter" }));
    expect(await screen.findByRole("dialog")).toHaveTextContent("Pesan untuk Brave Otter.");
    expect(screen.getByRole("button", { name: "Kirim pesan" })).toBeDisabled();
  });
});
