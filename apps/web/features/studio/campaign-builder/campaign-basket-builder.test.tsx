import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { RewardBasket } from "@yourtal/contracts/reward/reward-basket";
import { RegionProvider } from "@/features/region/region-context";
import { StudioIntlProvider } from "../studio-test-i18n";
import {
  getCashPoolLedgerLive,
  getRewardBasketLive,
  setRewardBasketLive,
} from "./campaign-basket-actions";
import { CampaignBasketBuilder } from "./campaign-basket-builder";

vi.mock("./campaign-basket-actions", () => ({
  getRewardBasketLive: vi.fn(),
  setRewardBasketLive: vi.fn(),
  getCashPoolLedgerLive: vi.fn(),
  payBasketDepositLive: vi.fn(),
}));

const BUSINESS = "00000000-0000-4000-8000-000000000601";
const CAMPAIGN = "00000000-0000-4000-8000-000000000001";

function basket(overrides: Partial<RewardBasket> = {}): RewardBasket {
  return {
    campaignId: CAMPAIGN,
    region: "AU",
    cashAvailable: false,
    cash: null,
    lines: [],
    ...overrides,
  };
}

function mount() {
  return render(
    <StudioIntlProvider>
      <RegionProvider region="AU">
        <CampaignBasketBuilder businessId={BUSINESS} campaignId={CAMPAIGN} />
      </RegionProvider>
    </StudioIntlProvider>,
  );
}

beforeEach(() => {
  vi.mocked(getRewardBasketLive).mockReset();
  vi.mocked(setRewardBasketLive).mockReset();
  vi.mocked(getCashPoolLedgerLive).mockReset();
  // The deposit panel has its own test; here it just fails quietly so its totals do not repeat the pool's.
  vi.mocked(getCashPoolLedgerLive).mockResolvedValue({ ok: false, message: "unavailable" });
});

describe("CampaignBasketBuilder", () => {
  it("offers every non-cash kind and hides cash while the simulation is off", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({ ok: true, value: basket() });
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add a reward" }));
    const options = screen.getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual([
      "Your loyalty points",
      "Voucher",
      "Freebie",
      "Prize",
      "Competition entry",
      "Instant gift",
    ]);
    expect(screen.queryByText("Cash rewards (test mode)")).not.toBeInTheDocument();
  });

  it("saves a named line and says so", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({ ok: true, value: basket() });
    vi.mocked(setRewardBasketLive).mockImplementation((_b, _c, body) =>
      Promise.resolve({
        ok: true,
        value: basket({ lines: body.lines.map((l) => ({ ...l, issuedUnits: 0 })) }),
      }),
    );
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add a reward" }));
    await userEvent.type(screen.getByLabelText("Name viewers see"), "Free coffee");
    await userEvent.click(screen.getByRole("button", { name: "Save basket" }));
    expect(await screen.findByRole("status")).toHaveTextContent("Basket saved.");
    expect(vi.mocked(setRewardBasketLive).mock.calls[0]?.[2].lines[0]).toMatchObject({
      kind: "freebie",
      title: "Free coffee",
    });
  });

  it("refuses an unnamed line before calling the API", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({ ok: true, value: basket() });
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Add a reward" }));
    await userEvent.click(screen.getByRole("button", { name: "Save basket" }));
    expect(await screen.findByText(/Give this reward a name/)).toBeInTheDocument();
    expect(setRewardBasketLive).not.toHaveBeenCalled();
  });

  it("shows the simulated pool's deposit, what was given and what is refundable", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({
      ok: true,
      value: basket({
        cashAvailable: true,
        cash: {
          currency: "AUD",
          depositMinor: 10_000,
          perViewerMinor: 250,
          thresholdCorrect: null,
          paidMinor: 2_500,
          refundedMinor: 0,
          refundableMinor: 7_500,
          simulated: true,
        },
      } as Partial<RewardBasket>),
    });
    mount();
    expect(await screen.findByText("Cash rewards (test mode)")).toBeInTheDocument();
    expect(screen.getByRole("switch", { name: "Add a cash pool" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(screen.getByText("AUD $100.00")).toBeInTheDocument();
    expect(screen.getByText("AUD $25.00")).toBeInTheDocument();
    expect(screen.getByText("AUD $75.00")).toBeInTheDocument();
    expect(screen.getByText("30")).toBeInTheDocument();
  });

  it("says what each viewer earns in AUD $ and tells the preview", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({
      ok: true,
      value: basket({
        cashAvailable: true,
        cash: {
          currency: "AUD",
          depositMinor: 10_000,
          perViewerMinor: 250,
          thresholdCorrect: null,
          paidMinor: 0,
          refundedMinor: 0,
          refundableMinor: 10_000,
          simulated: true,
        },
      } as Partial<RewardBasket>),
    });
    const onCashChange = vi.fn();
    render(
      <StudioIntlProvider>
        <RegionProvider region="AU">
          <CampaignBasketBuilder
            businessId={BUSINESS}
            campaignId={CAMPAIGN}
            onCashChange={onCashChange}
          />
        </RegionProvider>
      </StudioIntlProvider>,
    );
    expect(await screen.findByText("Viewers earn up to AUD $2.50")).toBeInTheDocument();
    // The text is on screen one commit before the passive effect that reports the amount
    // has run, so a slow runner sees the previous call (null). Wait for the effect.
    await waitFor(() =>
      expect(onCashChange).toHaveBeenLastCalledWith({ amountMinor: 250, currency: "AUD" }),
    );
  });

  it("words a refusal from the API in the author's language", async () => {
    vi.mocked(getRewardBasketLive).mockResolvedValue({ ok: true, value: basket() });
    vi.mocked(setRewardBasketLive).mockResolvedValue({
      ok: false,
      message: "raw",
      code: "campaign_not_draft",
    });
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Save basket" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The basket can only change while the campaign is a draft.",
    );
  });

  it("says when the basket could not be loaded", async () => {
    vi.mocked(getRewardBasketLive).mockRejectedValue(new Error("offline"));
    mount();
    expect(await screen.findByText(/couldn't be loaded/)).toBeInTheDocument();
  });
});
