import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
import { StudioIntlProvider } from "../studio-test-i18n";
import { getCashPoolLedgerLive, payBasketDepositLive } from "./campaign-basket-actions";
import { CampaignBasketDeposit } from "./campaign-basket-deposit";

vi.mock("./campaign-basket-actions", () => ({
  getCashPoolLedgerLive: vi.fn(),
  payBasketDepositLive: vi.fn(),
}));

const BUSINESS = "00000000-0000-4000-8000-000000000601";
const CAMPAIGN = "00000000-0000-4000-8000-000000000001";

function ledger(overrides: Partial<CashPoolLedger> = {}): CashPoolLedger {
  return {
    campaignId: CAMPAIGN,
    currency: "AUD",
    depositState: "unpaid",
    depositMinor: 10_000,
    paidOutMinor: 0,
    refundedMinor: 0,
    heldMinor: 0,
    settled: false,
    reconciled: true,
    uplift: { enabled: false, depositMinor: 0, spentMinor: 0, refundedMinor: 0, heldMinor: 0 },
    simulated: true,
    events: [],
    ...overrides,
  } as unknown as CashPoolLedger;
}

const PAID = {
  depositState: "paid",
  paidOutMinor: 2_500,
  heldMinor: 7_500,
  events: [
    { kind: "deposit", amountMinor: 10_000, railRef: "SIM-1", at: "2026-12-01T00:00:00.000Z" },
    { kind: "payout", amountMinor: 2_500, railRef: null, at: "2026-12-02T00:00:00.000Z" },
  ],
} as Partial<CashPoolLedger>;

function mount() {
  return render(
    <StudioIntlProvider>
      <CampaignBasketDeposit businessId={BUSINESS} campaignId={CAMPAIGN} />
    </StudioIntlProvider>,
  );
}

beforeEach(() => {
  vi.mocked(getCashPoolLedgerLive).mockReset();
  vi.mocked(payBasketDepositLive).mockReset();
});

describe("CampaignBasketDeposit", () => {
  it("shows an unpaid deposit with a Pay deposit button, and pays it", async () => {
    vi.mocked(getCashPoolLedgerLive).mockResolvedValue({ ok: true, value: ledger() });
    vi.mocked(payBasketDepositLive).mockResolvedValue({
      ok: true,
      value: ledger({
        ...PAID,
        paidOutMinor: 0,
        heldMinor: 10_000,
        events: [PAID.events![0]!],
      } as Partial<CashPoolLedger>),
    });
    mount();
    expect(await screen.findByText("Unpaid")).toBeInTheDocument();
    expect(screen.getByText("Simulated payment: nothing is charged.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Pay deposit" }));
    expect(await screen.findByText("Paid")).toBeInTheDocument();
    expect(payBasketDepositLive).toHaveBeenCalledWith(BUSINESS, CAMPAIGN, undefined);
    expect(screen.queryByRole("button", { name: "Pay deposit" })).not.toBeInTheDocument();
  });

  it("lays out the reconciliation rows and says they add up", async () => {
    vi.mocked(getCashPoolLedgerLive).mockResolvedValue({ ok: true, value: ledger(PAID) });
    mount();
    expect(await screen.findByText("Reconciled")).toBeInTheDocument();
    const section = screen.getByRole("region", { name: "Deposit and reconciliation" });
    // The movements list repeats "Deposit" as an event name, so read the rows from the list of totals.
    const totals = section.querySelector("dl") as HTMLElement;
    const row = (label: string) => within(totals).getByText(label).nextElementSibling;
    expect(row("Deposit")).toHaveTextContent("AUD $100.00");
    expect(row("Paid out to viewers")).toHaveTextContent("AUD $25.00");
    expect(row("Still held")).toHaveTextContent("AUD $75.00");
    expect(row("Refunded to you")).toHaveTextContent("After the campaign ends");
    expect(screen.queryByRole("button", { name: "Pay deposit" })).not.toBeInTheDocument();
  });

  it("shows the refund once the campaign has ended", async () => {
    vi.mocked(getCashPoolLedgerLive).mockResolvedValue({
      ok: true,
      value: ledger({
        ...PAID,
        refundedMinor: 7_500,
        heldMinor: 0,
        settled: true,
        events: [
          ...PAID.events!,
          { kind: "refund", amountMinor: 7_500, railRef: "SIM-2", at: "2026-12-05T00:00:00.000Z" },
        ],
      } as Partial<CashPoolLedger>),
    });
    mount();
    const section = await screen.findByRole("region", { name: "Deposit and reconciliation" });
    expect(within(section).getByText("Refunded to you").nextElementSibling).toHaveTextContent(
      "AUD $75.00",
    );
    expect(within(section).getByText(/unspent cash was refunded to you/)).toBeInTheDocument();
  });

  it("flags a pool whose rows do not add up", async () => {
    vi.mocked(getCashPoolLedgerLive).mockResolvedValue({
      ok: true,
      value: ledger({ ...PAID, reconciled: false }),
    });
    mount();
    expect(await screen.findByText("Doesn't add up")).toBeInTheDocument();
  });

  it("says when paying fails and keeps the button", async () => {
    vi.mocked(getCashPoolLedgerLive).mockResolvedValue({ ok: true, value: ledger() });
    vi.mocked(payBasketDepositLive).mockResolvedValue({ ok: false, message: "no" });
    mount();
    await userEvent.click(await screen.findByRole("button", { name: "Pay deposit" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The deposit couldn't be paid.");
    expect(screen.getByRole("button", { name: "Pay deposit" })).toBeInTheDocument();
  });

  it("says when the ledger could not be loaded", async () => {
    vi.mocked(getCashPoolLedgerLive).mockRejectedValue(new Error("offline"));
    mount();
    expect(await screen.findByText(/deposit couldn't be loaded/)).toBeInTheDocument();
  });
});
