import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { OPEN_TENDERS_FOR_BUSINESS, minor } from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { placeTenderBidAction } from "./studio-tenders-actions";
import { TendersScreen } from "./tenders-screen";

vi.mock("./studio-tenders-actions", () => ({ placeTenderBidAction: vi.fn() }));
const place = vi.mocked(placeTenderBidAction);
beforeEach(() => place.mockReset());

const CATEGORIES = ["food_drink", "health_beauty", "sport_outdoors"] as const;
const BUSINESS = "b0000000-0000-4000-8000-000000000001";

function renderScreen(canEdit = true) {
  return renderOffers(
    <TendersScreen
      data={OPEN_TENDERS_FOR_BUSINESS}
      businessId={BUSINESS}
      categories={CATEGORIES}
      canEdit={canEdit}
    />,
  );
}
const card = (title: string) =>
  screen.getAllByTestId("studio-tender").find((el) => within(el).queryByText(title))!;

describe("TendersScreen", () => {
  it("lists each tender with category, budget, area, closing time and offer count", () => {
    renderScreen();
    const shoes = card("Running shoes, size 10");
    expect(within(shoes).getByText(/Sport and outdoors/)).toBeInTheDocument();
    expect(within(shoes).getByText(/Area: Bondi/)).toBeInTheDocument();
    expect(within(shoes).getByText("Budget AUD $80.00 to AUD $150.00")).toBeInTheDocument();
    expect(within(shoes).getByText(/3 offers/)).toBeInTheDocument();
    expect(within(shoes).getByText("You haven't made an offer yet.")).toBeInTheDocument();
  });

  it("shows this business's own offer and no bid form on a tender it already bid on", () => {
    renderScreen();
    const hair = card("Haircut and colour");
    expect(within(hair).getByTestId("my-offer")).toHaveTextContent("Your offer: AUD $155.00");
    expect(within(hair).getByText(/Commission: AUD \$0\.00/)).toBeInTheDocument();
    expect(within(hair).queryByRole("button", { name: "Send offer" })).not.toBeInTheDocument();
  });

  it("converts the typed price to cents and sends the one offer", async () => {
    place.mockResolvedValue({
      ok: true,
      value: {
        ...OPEN_TENDERS_FOR_BUSINESS.tenders[0]!,
        offerCount: 4,
        myBid: {
          bidId: "9d2f0000-0000-4000-8000-0000000000aa",
          priceMinor: minor(9500),
          note: "Boxed",
          validUntil: "2026-12-21T04:00:00.000Z",
          state: "active",
          commissionMinor: minor(0),
        },
      },
    });
    renderScreen();
    const shoes = card("Running shoes, size 10");
    await userEvent.type(within(shoes).getByLabelText("Your price (AUD)"), "95");
    await userEvent.type(within(shoes).getByLabelText("Note (optional)"), "Boxed");
    await userEvent.click(within(shoes).getByRole("button", { name: "Send offer" }));
    expect(place).toHaveBeenCalledWith(BUSINESS, OPEN_TENDERS_FOR_BUSINESS.tenders[0]!.tenderId, {
      priceMinor: 9500,
      note: "Boxed",
      validDays: 14,
    });
    expect(await within(shoes).findByText("Offer sent.")).toBeInTheDocument();
    expect(within(shoes).getByTestId("my-offer")).toHaveTextContent("Your offer: AUD $95.00");
    expect(within(shoes).queryByRole("button", { name: "Send offer" })).not.toBeInTheDocument();
  });

  it("refuses a missing price without calling the API", async () => {
    renderScreen();
    const shoes = card("Running shoes, size 10");
    await userEvent.click(within(shoes).getByRole("button", { name: "Send offer" }));
    expect(within(shoes).getByRole("alert")).toHaveTextContent("Enter a price");
    expect(place).not.toHaveBeenCalled();
  });

  it("words a duplicate-offer refusal", async () => {
    place.mockResolvedValue({ ok: false, code: "tender_bid_exists" });
    renderScreen();
    const shoes = card("Running shoes, size 10");
    await userEvent.type(within(shoes).getByLabelText("Your price (AUD)"), "95");
    await userEvent.click(within(shoes).getByRole("button", { name: "Send offer" }));
    expect(
      await within(shoes).findByText("You've already made an offer on this tender."),
    ).toBeInTheDocument();
  });

  it("offers no bid form to a role that may only view", () => {
    renderScreen(false);
    expect(screen.queryByRole("button", { name: "Send offer" })).not.toBeInTheDocument();
  });

  it("filters by category with a plain GET form that keeps the business", () => {
    renderScreen();
    const filter = screen.getByLabelText("Category");
    expect(within(filter).getByRole("option", { name: "All categories" })).toBeInTheDocument();
    expect(filter.closest("form")).toHaveAttribute("method", "get");
    expect(filter.closest("form")?.querySelector('input[name="business"]')).toHaveValue(BUSINESS);
  });

  it("never names the member behind a tender", () => {
    const { container } = renderScreen();
    expect(container.textContent).not.toMatch(/posted by|member name|avatar/i);
  });
});
