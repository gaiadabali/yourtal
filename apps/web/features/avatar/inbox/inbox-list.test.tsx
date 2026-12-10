import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { AvatarInboxItem } from "@yourtal/contracts/avatar/avatar-inbox";
import {
  discardInboxItemAction,
  forwardInboxItemAction,
  loadMoreInboxAction,
  markInboxItemReadAction,
} from "./avatar-inbox-actions";
import { InboxIntl } from "./inbox-test-i18n";
import { InboxList } from "./inbox-list";

vi.mock("./avatar-inbox-actions", () => ({
  loadMoreInboxAction: vi.fn(),
  markInboxItemReadAction: vi.fn(),
  discardInboxItemAction: vi.fn(),
  forwardInboxItemAction: vi.fn(),
}));

const load = vi.mocked(loadMoreInboxAction);
const markRead = vi.mocked(markInboxItemReadAction);
const discard = vi.mocked(discardInboxItemAction);
const forward = vi.mocked(forwardInboxItemAction);

const itemOf = (over: Partial<AvatarInboxItem> = {}): AvatarInboxItem => ({
  id: "00000000-0000-4000-8000-000000000001",
  channel: "text",
  senderLabel: "Harbour Grind",
  subject: "Your coffee is ready",
  body: "Show this text at the counter.",
  simulated: true,
  source: "staff_tool",
  state: "unread",
  createdAt: "2026-12-10T01:30:00.000Z",
  ...over,
});

const DEMO = itemOf();
const REAL = itemOf({
  id: "00000000-0000-4000-8000-000000000002",
  channel: "post",
  senderLabel: "YourTal",
  subject: "",
  body: "A letter is on its way.",
  simulated: false,
  source: "vendor",
  state: "read",
});

function mount(
  items: AvatarInboxItem[],
  over: { nextCursor?: string | null; unread?: number; locale?: "en-AU" | "id-ID" } = {},
) {
  return render(
    <InboxIntl locale={over.locale ?? "en-AU"}>
      <InboxList
        initial={{
          items,
          nextCursor: over.nextCursor ?? null,
          unread: over.unread ?? items.filter((i) => i.state === "unread").length,
        }}
      />
    </InboxIntl>,
  );
}

const card = (name: string) => screen.getByRole("article", { name });

beforeEach(() => {
  vi.resetAllMocks();
});

describe("InboxList", () => {
  it("lists each item with channel, sender, subject, body, time and the unread marker", () => {
    mount([DEMO, REAL]);
    const first = within(card("Your coffee is ready"));
    expect(first.getByText("Text")).toBeInTheDocument();
    expect(first.getByText("From Harbour Grind")).toBeInTheDocument();
    expect(first.getByText("Show this text at the counter.")).toBeInTheDocument();
    expect(first.getByText("Unread")).toBeInTheDocument();
    expect(first.getByText(/10 Dec 2026/)).toBeInTheDocument();
    // No subject: the channel names the item.
    const second = within(card("Piece of post"));
    expect(second.getByText("Post")).toBeInTheDocument();
    expect(second.queryByText("Unread")).not.toBeInTheDocument();
    expect(screen.getByText("1 unread")).toBeInTheDocument();
  });

  it("shows the Demo badge and the contacts line only for demo items", () => {
    mount([DEMO, REAL]);
    expect(within(card("Your coffee is ready")).getByText("Demo")).toBeInTheDocument();
    expect(within(card("Piece of post")).queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.getAllByText(/^Demo number and P\.O\. Box\./)).toHaveLength(1);
  });

  it("shows no demo line when no item is a demo", () => {
    mount([REAL]);
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo number/)).not.toBeInTheDocument();
  });

  it("says plainly that nothing was posted or sent when a demo item is forwarded", async () => {
    forward.mockResolvedValueOnce({
      ok: true,
      value: { forwarded: false, reason: "demo_nothing_to_forward", item: DEMO },
    });
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Forward" }));
    expect(
      await screen.findByText(
        "This is a demo message. Nothing was posted or sent, so there is nothing to forward.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/simulat|fake|staging|test mode/i)).not.toBeInTheDocument();
  });

  it("marks a forward request on a real item", async () => {
    forward.mockResolvedValueOnce({
      ok: true,
      value: {
        forwarded: true,
        reason: null,
        item: { ...REAL, state: "forward_requested" },
      },
    });
    const user = userEvent.setup();
    mount([REAL]);
    await user.click(screen.getByRole("button", { name: "Forward" }));
    expect(await screen.findByText("Forward requested.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Forward" })).not.toBeInTheDocument();
  });

  it("marks an item read with the updated item and counts down the unread total", async () => {
    markRead.mockResolvedValueOnce({ ok: true, value: { ...DEMO, state: "read" } });
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(await screen.findByText("Everything is read.")).toBeInTheDocument();
    expect(screen.queryByText("Unread")).not.toBeInTheDocument();
  });

  it("patches the item itself when the API answers with no body", async () => {
    markRead.mockResolvedValueOnce({ ok: true, value: null });
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(await screen.findByText("Everything is read.")).toBeInTheDocument();
  });

  it("asks before discarding, then drops the item and shows the empty state", async () => {
    discard.mockResolvedValueOnce({ ok: true, value: null });
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Discard" }));
    expect(discard).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Yes, discard" }));
    expect(await screen.findByRole("heading", { name: "Nothing here yet" })).toBeInTheDocument();
    expect(discard).toHaveBeenCalledWith(DEMO.id);
  });

  it("keeps the item when the member backs out of a discard", async () => {
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Discard" }));
    await user.click(screen.getByRole("button", { name: "Keep" }));
    expect(discard).not.toHaveBeenCalled();
    expect(card("Your coffee is ready")).toBeInTheDocument();
  });

  it("says so when an action fails and leaves the item as it was", async () => {
    markRead.mockResolvedValueOnce({ ok: false, code: "failed" });
    const user = userEvent.setup();
    mount([DEMO]);
    await user.click(screen.getByRole("button", { name: "Mark as read" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("That didn't work.");
    expect(screen.getByText("Unread")).toBeInTheDocument();
  });

  it("shows the empty state when there is nothing", () => {
    mount([]);
    expect(screen.getByRole("heading", { name: "Nothing here yet" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("loads the next page with the cursor and hides the button at the end", async () => {
    const older = itemOf({
      id: "00000000-0000-4000-8000-000000000003",
      subject: "An older text",
      state: "read",
    });
    load.mockResolvedValueOnce({
      ok: true,
      value: { available: true, items: [DEMO, older], nextCursor: null, unread: 1 },
    });
    const user = userEvent.setup();
    mount([DEMO], { nextCursor: "abc" });
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("article", { name: "An older text" })).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith("abc");
    // The repeated item is not listed twice.
    expect(screen.getAllByRole("article")).toHaveLength(2);
    expect(screen.queryByRole("button", { name: "Load more" })).not.toBeInTheDocument();
  });

  it("keeps the button and says so when a page fails to load", async () => {
    load.mockResolvedValueOnce({ ok: false, code: "failed" });
    const user = userEvent.setup();
    mount([DEMO], { nextCursor: "abc" });
    await user.click(screen.getByRole("button", { name: "Load more" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("More messages couldn't be loaded");
    expect(screen.getByRole("button", { name: "Load more" })).toBeEnabled();
  });

  it("reads in Bahasa Indonesia", () => {
    mount([DEMO], { locale: "id-ID" });
    expect(screen.getByText("SMS")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Tandai sudah dibaca" })).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
  });
});
