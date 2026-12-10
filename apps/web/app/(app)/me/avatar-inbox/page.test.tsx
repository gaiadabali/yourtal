import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { AvatarInboxPage } from "@yourtal/contracts/avatar/avatar-inbox";
import avatarInboxEn from "@/messages/en-AU/avatarInbox.json";
import AvatarInboxPage_ from "./page";

const mocks = vi.hoisted(() => ({ inbox: vi.fn(), notFound: vi.fn() }));

vi.mock("@/features/avatar/inbox/avatar-inbox-data", () => ({ getAvatarInbox: mocks.inbox }));
vi.mock("@/features/avatar/inbox/inbox-list", () => ({
  InboxList: ({ initial }: { initial: { items: unknown[] } }) => (
    <p data-testid="list">{initial.items.length} items</p>
  ),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    mocks.notFound();
    throw new Error("NEXT_NOT_FOUND");
  },
}));
vi.mock("next-intl/server", async () => {
  const { createTranslator } = await import("next-intl");
  return {
    getTranslations: (namespace: "avatarInbox") =>
      Promise.resolve(
        createTranslator({
          locale: "en-AU",
          messages: { avatarInbox: avatarInboxEn },
          namespace,
        } as never),
      ),
  };
});

const page = (over: Partial<AvatarInboxPage> = {}): AvatarInboxPage => ({
  available: true,
  items: [],
  nextCursor: null,
  unread: 0,
  ...over,
});

beforeEach(() => {
  vi.resetAllMocks();
});

describe("/me/avatar-inbox", () => {
  it("answers not found while the inbox is not available", async () => {
    mocks.inbox.mockResolvedValue({ ok: true, data: page({ available: false }) });
    await expect(AvatarInboxPage_()).rejects.toThrow("NEXT_NOT_FOUND");
    expect(mocks.notFound).toHaveBeenCalled();
  });

  it("answers not found when the account may not have an inbox", async () => {
    mocks.inbox.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 403, code: "forbidden", message: "no" },
    });
    await expect(AvatarInboxPage_()).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("shows the heading, the line pointing to Spambank and the list", async () => {
    mocks.inbox.mockResolvedValue({ ok: true, data: page() });
    render(await AvatarInboxPage_());
    expect(screen.getByRole("heading", { level: 1, name: "Avatar inbox" })).toBeInTheDocument();
    expect(
      screen.getByText(/Email for your avatar arrives in your Spambank inbox\./),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open Spambank" })).toHaveAttribute("href", "/mail");
    expect(screen.getByTestId("list")).toBeInTheDocument();
  });

  it("explains a failed read instead of leaving a blank page", async () => {
    mocks.inbox.mockResolvedValue({ ok: false, error: { kind: "network", message: "down" } });
    render(await AvatarInboxPage_());
    expect(screen.getByText("Couldn't load your avatar's inbox")).toBeInTheDocument();
    expect(screen.queryByTestId("list")).not.toBeInTheDocument();
  });
});
