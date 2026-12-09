import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { OutletSpendView, PartnerOutlet } from "@yourtal/contracts/reward/partner-outlet";
import { createOutletSpendAction } from "../wallet-plus-actions";
import { OutletsPanel } from "./outlets-panel";
import { WalletExtrasIntl } from "./wallet-extras-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../wallet-plus-actions", () => ({ createOutletSpendAction: vi.fn() }));

const outlet: PartnerOutlet = {
  outletId: "00000000-0000-4000-8000-000000000b01",
  region: "AU",
  businessId: "biz-1",
  name: "Bean Corner",
  district: "Seminyak",
  upliftBps: 10_000,
  currency: "AUD",
  upliftBudgetLeftMinor: 100_000,
} as unknown as PartnerOutlet;

const issued: OutletSpendView = {
  spendId: "00000000-0000-4000-8000-000000000c01",
  outletId: outlet.outletId,
  outletName: "Bean Corner",
  state: "issued",
  funding: {
    currency: "AUD",
    memberCashMinor: 500,
    businessUpliftMinor: 500,
    counterValueMinor: 1_000,
  },
  code: "K7M2-9QPX",
  expiresAt: "2026-12-07T05:15:00.000Z",
  createdAt: "2026-12-07T05:00:00.000Z",
  capturedAt: null,
} as unknown as OutletSpendView;

function mount(spends: OutletSpendView[] = []) {
  return render(
    <WalletExtrasIntl>
      <OutletsPanel
        outlets={[outlet]}
        spends={spends}
        cash={{ currency: "AUD", availableMinor: 2_000 }}
      />
    </WalletExtrasIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(createOutletSpendAction).mockReset();
});

describe("OutletsPanel", () => {
  it("lists an outlet with its district and the 'worth up to' line from its uplift", () => {
    mount();
    expect(screen.getByRole("heading", { name: "Bean Corner" })).toBeInTheDocument();
    expect(screen.getByText("Seminyak")).toBeInTheDocument();
    expect(screen.getByText("Every AUD $1 is worth up to AUD $2 here")).toBeInTheDocument();
  });

  it("previews the funding as two lines, the business's uplift apart from the member's cash", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Amount to spend (AUD)"), "5");
    expect(screen.getByText("Your cash")).toBeInTheDocument();
    expect(screen.getByText("Added by Bean Corner")).toBeInTheDocument();
    expect(screen.getByText("Value at the counter")).toBeInTheDocument();
    expect(screen.getByText("AUD $10.00")).toBeInTheDocument();
  });

  it("caps the preview at what the business has left", async () => {
    const user = userEvent.setup();
    render(
      <WalletExtrasIntl>
        <OutletsPanel
          outlets={[{ ...outlet, upliftBudgetLeftMinor: 200 } as PartnerOutlet]}
          spends={[]}
          cash={{ currency: "AUD", availableMinor: 2_000 }}
        />
      </WalletExtrasIntl>,
    );
    await user.type(screen.getByLabelText("Amount to spend (AUD)"), "5");
    expect(screen.getByText("AUD $7.00")).toBeInTheDocument();
  });

  it("shows the code big and as text, with its funding lines and the time it lapses", async () => {
    vi.mocked(createOutletSpendAction).mockResolvedValue({ ok: true, value: issued });
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Amount to spend (AUD)"), "5");
    await user.click(screen.getByRole("button", { name: "Get my code" }));
    await waitFor(() =>
      expect(createOutletSpendAction).toHaveBeenCalledWith(outlet.outletId, { amountMinor: 500 }),
    );
    const heading = await screen.findByRole("heading", { name: "Show this code at Bean Corner" });
    const section = heading.closest("section")!;
    expect(within(section).getByTestId("outlet-spend-code")).toHaveTextContent("K7M2-9QPX");
    expect(within(section).getByText("Value at the counter")).toBeInTheDocument();
    expect(within(section).getByText(/Good for 15 minutes/)).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("refuses more than the cash available without calling the API", async () => {
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Amount to spend (AUD)"), "50");
    await user.click(screen.getByRole("button", { name: "Get my code" }));
    expect(screen.getByText("You don't have that much cash available.")).toBeInTheDocument();
    expect(createOutletSpendAction).not.toHaveBeenCalled();
  });

  it("lists past spends with their funding and state, and never a code", () => {
    mount([{ ...issued, state: "captured", capturedAt: "2026-12-07T05:05:00.000Z" }]);
    const history = screen.getByRole("region", { name: "Your spends" });
    expect(within(history).getByText("Used")).toBeInTheDocument();
    expect(within(history).getByText("Added by Bean Corner")).toBeInTheDocument();
    expect(history.textContent).not.toContain("K7M2");
  });
});
