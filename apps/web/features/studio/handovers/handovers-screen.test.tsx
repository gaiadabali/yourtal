import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { StudioHandover } from "@yourtal/contracts/reward/holding-handover";
import { markHandoverSentAction } from "./handovers-actions";
import { HandoversScreen, type HandoversScreenProps } from "./handovers-screen";
import { StudioHandoversIntl } from "./handovers-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./handovers-actions", () => ({ markHandoverSentAction: vi.fn() }));
const markSent = vi.mocked(markHandoverSentAction);

const BUSINESS = "b0000000-0000-4000-8000-000000000001";

function handover(overrides: Partial<StudioHandover> = {}): StudioHandover {
  return {
    holdingId: "00000000-0000-4000-8000-000000000201",
    itemTitle: "Free coffee",
    itemKind: "freebie",
    quantity: 1,
    source: "campaign",
    method: "email",
    state: "requested",
    avatar: {
      avatarName: "Brave Otter",
      avatarEmail: "brave.otter@spambank.example",
      avatarPhone: null,
      avatarPoBox: null,
    },
    addressIsDemo: false,
    requestedAt: "2026-12-08T12:00:00.000Z",
    sentAt: null,
    receivedAt: null,
    ...overrides,
  };
}

const EMPTY = { to_send: [], sent: [], done: [] } as const;

function mount(props: Partial<HandoversScreenProps> = {}, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <StudioHandoversIntl locale={locale}>
      <HandoversScreen available lists={EMPTY} businessId={BUSINESS} canEdit {...props} />
    </StudioHandoversIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  markSent.mockReset();
});

describe("HandoversScreen", () => {
  it("says calmly that handovers are not switched on, with no tabs", () => {
    mount({ available: false });
    expect(screen.getByText("Handovers are not switched on yet.")).toBeInTheDocument();
    expect(screen.queryByRole("tab")).not.toBeInTheDocument();
    expect(screen.queryByText(/coming soon/i)).not.toBeInTheDocument();
  });

  it("opens on To send and switches between the three stages", async () => {
    const user = userEvent.setup();
    mount({
      lists: {
        to_send: [handover()],
        sent: [
          handover({
            holdingId: "00000000-0000-4000-8000-000000000202",
            itemTitle: "Hamper",
            state: "sent",
            sentAt: "2026-12-09T12:00:00.000Z",
          }),
        ],
        done: [
          handover({
            holdingId: "00000000-0000-4000-8000-000000000203",
            itemTitle: "T-shirt",
            state: "received",
            sentAt: "2026-12-09T12:00:00.000Z",
            receivedAt: "2026-12-10T12:00:00.000Z",
          }),
        ],
      },
    });
    expect(screen.getByRole("tab", { name: "To send", selected: true })).toBeInTheDocument();
    expect(screen.getByText("Free coffee")).toBeInTheDocument();
    expect(screen.queryByText("Hamper")).not.toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Sent" }));
    expect(screen.getByText("Hamper")).toBeInTheDocument();
    expect(screen.queryByText("Free coffee")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark as sent/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Sent 9 Dec 2026/)).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Done" }));
    expect(screen.getByText("T-shirt")).toBeInTheDocument();
    expect(screen.getByText(/Received 10 Dec 2026/)).toBeInTheDocument();
  });

  it("moves between tabs with the arrow keys", async () => {
    const user = userEvent.setup();
    mount();
    screen.getByRole("tab", { name: "To send" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Sent", selected: true })).toBeInTheDocument();
  });

  it("explains each empty stage", async () => {
    const user = userEvent.setup();
    mount();
    expect(screen.getByRole("heading", { name: "Nothing to send" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Sent" }));
    expect(screen.getByRole("heading", { name: "Nothing on its way" })).toBeInTheDocument();
    await user.click(screen.getByRole("tab", { name: "Done" }));
    expect(screen.getByRole("heading", { name: "Nothing received yet" })).toBeInTheDocument();
  });

  it("shows the item, quantity, kind, where it came from, the avatar and the email exactly as given", () => {
    mount({
      lists: {
        ...EMPTY,
        to_send: [handover({ quantity: 3, itemKind: "instant_gift", source: "campaign" })],
      },
    });
    const row = screen.getByTestId("studio-handover");
    expect(within(row).getByRole("heading", { name: "Free coffee × 3" })).toBeInTheDocument();
    expect(within(row).getByText("Gift")).toBeInTheDocument();
    expect(within(row).getByText("From a campaign · By email")).toBeInTheDocument();
    expect(within(row).getByText("Brave Otter")).toBeInTheDocument();
    expect(within(row).getByText("brave.otter@spambank.example")).toBeInTheDocument();
  });

  it("labels a competition prize and shows its P.O. Box exactly as given", () => {
    mount({
      lists: {
        ...EMPTY,
        to_send: [
          handover({
            itemKind: "prize",
            source: "competition",
            method: "post",
            avatar: {
              avatarName: "Calm Koala",
              avatarEmail: null,
              avatarPhone: null,
              avatarPoBox: "PO Box 12, Sydney NSW 2000",
            },
          }),
        ],
      },
    });
    const row = screen.getByTestId("studio-handover");
    expect(within(row).getByText("Prize")).toBeInTheDocument();
    expect(within(row).getByText("From a competition · By post")).toBeInTheDocument();
    expect(within(row).getByText("PO Box 12, Sydney NSW 2000")).toBeInTheDocument();
    expect(within(row).queryByText(/Demo address/)).not.toBeInTheDocument();
  });

  it("shows a demo address as that, with no address and nothing to post", () => {
    mount({
      lists: {
        ...EMPTY,
        to_send: [
          handover({
            method: "post",
            addressIsDemo: true,
            avatar: {
              avatarName: "Calm Koala",
              avatarEmail: null,
              avatarPhone: null,
              avatarPoBox: null,
            },
          }),
        ],
      },
    });
    const row = screen.getByTestId("studio-handover");
    expect(within(row).getByText("Demo address. There is nothing to post.")).toBeInTheDocument();
    expect(within(row).queryByText("P.O. Box")).not.toBeInTheDocument();
    expect(within(row).getByText("Calm Koala")).toBeInTheDocument();
    // A demo claim is still marked as sent: that is what tells the member.
    expect(
      within(row).getByRole("button", { name: "Mark as sent: Free coffee" }),
    ).toBeInTheDocument();
  });

  it("never invents a member name or an address the API did not give", () => {
    mount({
      lists: {
        ...EMPTY,
        to_send: [
          handover({
            method: "email",
            avatar: {
              avatarName: "Calm Koala",
              avatarEmail: null,
              avatarPhone: null,
              avatarPoBox: null,
            },
          }),
        ],
      },
    });
    const row = screen.getByTestId("studio-handover");
    expect(within(row).queryByText("Email")).not.toBeInTheDocument();
    expect(within(row).queryByText("P.O. Box")).not.toBeInTheDocument();
  });

  it("marks a claim as sent, says so, and refreshes so it moves tabs", async () => {
    markSent.mockResolvedValue({ ok: true, value: handover({ state: "sent" }) });
    const user = userEvent.setup();
    mount({ lists: { ...EMPTY, to_send: [handover()] } });
    await user.click(screen.getByRole("button", { name: "Mark as sent: Free coffee" }));
    expect(markSent).toHaveBeenCalledWith(BUSINESS, "00000000-0000-4000-8000-000000000201");
    expect(await screen.findByText("Marked as sent.")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark as sent/ })).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it.each([
    ["feature_off", "Handovers are not switched on yet."],
    ["not_found", "We couldn't find this handover. It may have changed. Refresh the page."],
    ["boom", "Something went wrong. Please try again."],
  ])("says what %s means and keeps the button", async (code, message) => {
    markSent.mockResolvedValue({ ok: false, code });
    const user = userEvent.setup();
    mount({ lists: { ...EMPTY, to_send: [handover()] } });
    await user.click(screen.getByRole("button", { name: /Mark as sent/ }));
    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(screen.getByRole("button", { name: /Mark as sent/ })).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
  });

  it("gives a role that may only look no button to press", () => {
    mount({ canEdit: false, lists: { ...EMPTY, to_send: [handover()] } });
    expect(screen.getByText("Free coffee")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Mark as sent/ })).not.toBeInTheDocument();
  });

  it("reads in Indonesian for an id-ID business", () => {
    mount(
      {
        lists: {
          ...EMPTY,
          to_send: [
            handover({
              method: "post",
              addressIsDemo: true,
              avatar: {
                avatarName: "Calm Koala",
                avatarEmail: null,
                avatarPhone: null,
                avatarPoBox: null,
              },
            }),
          ],
        },
      },
      "id-ID",
    );
    expect(screen.getByRole("tab", { name: "Perlu dikirim" })).toBeInTheDocument();
    expect(
      screen.getByText("Alamat demo. Tidak ada yang perlu dikirim lewat pos."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Tandai sudah dikirim: Free coffee" }),
    ).toBeInTheDocument();
  });
});
