import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  counterTradeAction,
  createTradeOfferAction,
  respondToTradeAction,
} from "../wallet-plus-actions";
import type { TradeItemOption } from "./trade-items";
import type { TradeOfferWithAudit } from "./trade-offer-card";
import { TradesPanel } from "./trades-panel";
import { WalletExtrasIntl } from "./wallet-extras-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../wallet-plus-actions", () => ({
  createTradeOfferAction: vi.fn(),
  respondToTradeAction: vi.fn(),
  counterTradeAction: vi.fn(),
}));

const ITEM = "00000000-0000-4000-8000-000000000d01";
const items: TradeItemOption[] = [
  { key: `prize:${ITEM}`, kind: "prize", id: ITEM, title: "Weekend away" },
];

function offer(overrides: Partial<TradeOfferWithAudit>): TradeOfferWithAudit {
  return {
    offerId: "00000000-0000-4000-8000-000000000e01",
    direction: "received",
    itemKind: "voucher",
    itemTitle: "Coffee voucher",
    counterpartAvatar: "Brave Otter",
    price: null,
    state: "offered",
    createdAt: "2026-12-05T00:00:00.000Z",
    expiresAt: "2026-12-12T00:00:00.000Z",
    resolvedAt: null,
    audit: [{ event: "offered", actor: "Brave Otter", at: "2026-12-05T00:00:00.000Z" }],
    ...overrides,
  } as unknown as TradeOfferWithAudit;
}

function mount(props: Partial<React.ComponentProps<typeof TradesPanel>> = {}) {
  return render(
    <WalletExtrasIntl>
      <TradesPanel items={items} offers={[]} cashCurrency="AUD" {...props} />
    </WalletExtrasIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(createTradeOfferAction).mockReset();
  vi.mocked(respondToTradeAction).mockReset();
  vi.mocked(counterTradeAction).mockReset();
});

describe("TradesPanel offer form", () => {
  it("offers an item to an avatar name as a transfer", async () => {
    vi.mocked(createTradeOfferAction).mockResolvedValue({
      ok: true,
      value: offer({ direction: "sent", counterpartAvatar: "Calm Koala" }),
    });
    const user = userEvent.setup();
    mount();
    await user.selectOptions(screen.getByLabelText("What to offer"), `prize:${ITEM}`);
    await user.type(screen.getByLabelText("Their avatar name"), "Calm Koala");
    await user.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() =>
      expect(createTradeOfferAction).toHaveBeenCalledWith({
        itemKind: "prize",
        itemId: ITEM,
        recipientAvatarName: "Calm Koala",
        priceMinor: null,
      }),
    );
    expect(await screen.findByText("Offer sent to Calm Koala.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("sells for a cash price in minor units when cash is on", async () => {
    vi.mocked(createTradeOfferAction).mockResolvedValue({
      ok: true,
      value: offer({ direction: "sent" }),
    });
    const user = userEvent.setup();
    mount();
    await user.selectOptions(screen.getByLabelText("What to offer"), `prize:${ITEM}`);
    await user.type(screen.getByLabelText("Their avatar name"), "Calm Koala");
    await user.click(screen.getByRole("radio", { name: "Sell it for cash" }));
    await user.type(screen.getByLabelText("Price (AUD)"), "7.50");
    await user.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() =>
      expect(createTradeOfferAction).toHaveBeenCalledWith(
        expect.objectContaining({ priceMinor: 750 }),
      ),
    );
  });

  it("says sales are paid in demo cash once a price is typed, and not before", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("radio", { name: "Sell it for cash" }));
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    await user.type(screen.getByLabelText("Price (AUD)"), "7.50");
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText("Sales are paid in demo cash.")).toBeInTheDocument();
  });

  it("offers no price at all while cash is off", () => {
    mount({ cashCurrency: null });
    expect(screen.queryByRole("radio", { name: "Sell it for cash" })).not.toBeInTheDocument();
  });

  it("says why a refusal happened, in plain words", async () => {
    vi.mocked(createTradeOfferAction).mockResolvedValue({ ok: false, code: "recipient_not_found" });
    const user = userEvent.setup();
    mount();
    await user.selectOptions(screen.getByLabelText("What to offer"), `prize:${ITEM}`);
    await user.type(screen.getByLabelText("Their avatar name"), "Nobody Here");
    await user.click(screen.getByRole("button", { name: "Send offer" }));
    expect(
      await screen.findByText("We couldn't find that avatar name. Check the spelling."),
    ).toBeInTheDocument();
  });

  it("says there is nothing to offer when nothing is tradeable", () => {
    mount({ items: [] });
    expect(screen.getByText("You have nothing to offer right now.")).toBeInTheDocument();
  });
});

describe("TradesPanel offers", () => {
  it("lets the receiver accept or decline, naming the other member by avatar only", async () => {
    vi.mocked(respondToTradeAction).mockResolvedValue({
      ok: true,
      value: offer({ state: "accepted" }),
    });
    const user = userEvent.setup();
    mount({ offers: [offer({})] });
    const received = screen.getByRole("region", { name: "Received" });
    expect(within(received).getByText(/From Brave Otter/)).toBeInTheDocument();
    await user.click(within(received).getByRole("button", { name: "Accept Coffee voucher" }));
    await waitFor(() =>
      expect(respondToTradeAction).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000e01",
        "accept",
      ),
    );
    expect(refresh).toHaveBeenCalled();
    expect(
      within(received).getByRole("button", { name: "Decline Coffee voucher" }),
    ).toBeInTheDocument();
  });

  it("lets the sender cancel an open offer, and shows the audit trail", async () => {
    vi.mocked(respondToTradeAction).mockResolvedValue({
      ok: true,
      value: offer({ state: "cancelled" }),
    });
    const user = userEvent.setup();
    mount({
      offers: [
        offer({
          direction: "sent",
          price: { currency: "AUD", amountMinor: 750 },
          audit: [
            { event: "offered", actor: "Calm Koala", at: "2026-12-05T00:00:00.000Z" },
            { event: "delivered", actor: "YourTal", at: "2026-12-06T00:00:00.000Z" },
          ],
        } as Partial<TradeOfferWithAudit>),
      ],
    });
    const sent = screen.getByRole("region", { name: "Sent" });
    expect(within(sent).getByText("For AUD $7.50", { exact: false })).toBeInTheDocument();
    expect(within(sent).getByText(/To Brave Otter/)).toBeInTheDocument();
    expect(within(sent).getByText(/Delivered by YourTal/)).toBeInTheDocument();
    await user.click(within(sent).getByRole("button", { name: "Cancel offer of Coffee voucher" }));
    await waitFor(() =>
      expect(respondToTradeAction).toHaveBeenCalledWith(expect.any(String), "cancel"),
    );
  });

  it("marks an offer paid in demo cash, and only that one", () => {
    mount({
      offers: [
        offer({
          price: { currency: "AUD", amountMinor: 750 },
          simulated: true,
        } as Partial<TradeOfferWithAudit>),
        offer({
          offerId: "00000000-0000-4000-8000-000000000e02",
          itemTitle: "Free hamper",
          simulated: false,
        }),
      ],
    });
    expect(screen.getAllByText("Demo")).toHaveLength(1);
    expect(screen.getAllByText("Sales are paid in demo cash.")).toHaveLength(1);
  });

  it("offers no replies once an offer is closed", () => {
    mount({ offers: [offer({ state: "declined" })] });
    expect(
      screen.queryByRole("button", { name: /Accept|Decline|Cancel offer of/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByText("Declined")).toBeInTheDocument();
  });

  it("explains a refused reply", async () => {
    vi.mocked(respondToTradeAction).mockResolvedValue({ ok: false, code: "insufficient_cash" });
    const user = userEvent.setup();
    mount({
      offers: [
        offer({ price: { currency: "AUD", amountMinor: 750 } } as Partial<TradeOfferWithAudit>),
      ],
    });
    await user.click(screen.getByRole("button", { name: "Accept Coffee voucher" }));
    expect(await screen.findByText("You don't have enough cash for that.")).toBeInTheDocument();
  });
});

const COFFEE = "00000000-0000-4000-8000-000000000d02";
const VOUCHER = "00000000-0000-4000-8000-000000000d03";
const mine: TradeItemOption[] = [
  ...items,
  { key: `freebie:${COFFEE}`, kind: "freebie", id: COFFEE, title: "Free coffee" },
  { key: `voucher:${VOUCHER}`, kind: "voucher", id: VOUCHER, title: "Coffee voucher" },
];

describe("TradesPanel swaps", () => {
  it("offers a swap only while the API says swaps are on, and only for a non-voucher", async () => {
    const user = userEvent.setup();
    const { unmount } = mount({ items: mine, cashCurrency: null });
    await user.selectOptions(screen.getByLabelText("What to offer"), `prize:${ITEM}`);
    expect(screen.queryByRole("radio", { name: /Swap it/ })).not.toBeInTheDocument();
    unmount();

    mount({ items: mine, cashCurrency: null, swapEnabled: true });
    expect(screen.queryByRole("radio", { name: /Swap it/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("What to offer"), `voucher:${VOUCHER}`);
    expect(screen.queryByRole("radio", { name: /Swap it/ })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("What to offer"), `freebie:${COFFEE}`);
    expect(screen.getByRole("radio", { name: /Swap it/ })).toBeInTheDocument();
  });

  it("sends a swap with no price and shows no demo badge", async () => {
    vi.mocked(createTradeOfferAction).mockResolvedValue({
      ok: true,
      value: offer({ direction: "sent", counterpartAvatar: "Calm Koala" }),
    });
    const user = userEvent.setup();
    mount({ swapEnabled: true });
    await user.selectOptions(screen.getByLabelText("What to offer"), `prize:${ITEM}`);
    await user.type(screen.getByLabelText("Their avatar name"), "Calm Koala");
    await user.click(screen.getByRole("radio", { name: /Swap it/ }));
    expect(screen.queryByLabelText("Price (AUD)")).not.toBeInTheDocument();
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Send offer" }));
    await waitFor(() =>
      expect(createTradeOfferAction).toHaveBeenCalledWith({
        itemKind: "prize",
        itemId: ITEM,
        recipientAvatarName: "Calm Koala",
        priceMinor: null,
        swap: true,
      }),
    );
  });

  it("lets the recipient pick one of their own items, but never a voucher", async () => {
    vi.mocked(counterTradeAction).mockResolvedValue({
      ok: true,
      value: offer({ state: "countered" }),
    });
    const user = userEvent.setup();
    mount({ items: mine, swapEnabled: true, offers: [offer({ swap: true, itemKind: "prize" })] });
    const received = screen.getByRole("region", { name: "Received" });
    const picker = within(received).getByLabelText("Choose what to swap");
    expect(within(picker).queryByText(/Coffee voucher/)).not.toBeInTheDocument();
    expect(within(received).queryByText("Demo")).not.toBeInTheDocument();
    await user.selectOptions(picker, COFFEE);
    await user.click(within(received).getByRole("button", { name: /Offer an item in swap/ }));
    await waitFor(() =>
      expect(counterTradeAction).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000e01",
        COFFEE,
      ),
    );
    expect(refresh).toHaveBeenCalled();
    expect(
      within(received).getByRole("button", { name: "Decline Coffee voucher" }),
    ).toBeInTheDocument();
  });

  it("shows the sender both items on a countered swap, with accept, decline and cancel", async () => {
    vi.mocked(respondToTradeAction).mockResolvedValue({
      ok: true,
      value: offer({ state: "accepted" }),
    });
    const user = userEvent.setup();
    mount({
      offers: [
        offer({
          swap: true,
          direction: "sent",
          itemTitle: "Weekend away",
          state: "countered",
          counter: { title: "Free coffee", kind: "freebie" },
        }),
      ],
    });
    const sent = screen.getByRole("region", { name: "Sent" });
    expect(within(sent).getByText("Offered: Weekend away")).toBeInTheDocument();
    expect(within(sent).getByText("In return: Freebie: Free coffee")).toBeInTheDocument();
    expect(within(sent).getByText("Swap, no money moves")).toBeInTheDocument();
    expect(within(sent).queryByText("Demo")).not.toBeInTheDocument();
    expect(within(sent).getByRole("button", { name: "Decline Weekend away" })).toBeInTheDocument();
    expect(
      within(sent).getByRole("button", { name: "Cancel offer of Weekend away" }),
    ).toBeInTheDocument();
    await user.click(within(sent).getByRole("button", { name: "Accept swap of Weekend away" }));
    await waitFor(() =>
      expect(respondToTradeAction).toHaveBeenCalledWith(expect.any(String), "accept"),
    );
  });

  it("tells the recipient to wait once they have chosen, with no buttons to press", () => {
    mount({
      offers: [
        offer({
          swap: true,
          state: "countered",
          counter: { title: "Free coffee", kind: "freebie" },
        }),
      ],
    });
    const received = screen.getByRole("region", { name: "Received" });
    expect(within(received).getByText("Waiting for Brave Otter to decide.")).toBeInTheDocument();
    expect(
      within(received).queryByRole("button", { name: /Accept|Decline|Cancel/ }),
    ).not.toBeInTheDocument();
  });

  it("explains a refused counter", async () => {
    vi.mocked(counterTradeAction).mockResolvedValue({ ok: false, code: "item_in_handover" });
    const user = userEvent.setup();
    mount({ items: mine, offers: [offer({ swap: true })] });
    await user.selectOptions(screen.getByLabelText("Choose what to swap"), COFFEE);
    await user.click(screen.getByRole("button", { name: /Offer an item in swap/ }));
    expect(
      await screen.findByText("That item has a pickup or claim in progress."),
    ).toBeInTheDocument();
  });
});
