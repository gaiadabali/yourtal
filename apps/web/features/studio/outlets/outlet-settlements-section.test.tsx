import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type {
  OutletSettlement,
  StudioOutletSettlements,
} from "@yourtal/contracts/reward/outlet-settlement";
import { toMinorUnits } from "@yourtal/contracts/money";
import { OutletSettlementsSection } from "./outlet-settlements-section";
import { OutletsScreen } from "./outlets-screen";
import { StudioOutletsIntl } from "./outlets-test-i18n";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

function settlement(overrides: Partial<OutletSettlement> = {}): OutletSettlement {
  return {
    settlementId: "11111111-1111-4111-8111-111111111111",
    outletId: "00000000-0000-4000-8000-000000000301",
    outletName: "Corner kiosk",
    currency: "AUD",
    periodStart: "2026-12-07T00:00:00.000Z",
    periodEnd: "2026-12-14T00:00:00.000Z",
    spendMinor: toMinorUnits(1000),
    upliftMinor: toMinorUnits(500),
    totalMinor: toMinorUnits(1500),
    state: "open",
    transferRef: null,
    approvedAt: null,
    paidAt: null,
    failureReason: null,
    ...overrides,
  };
}

function mount(data: StudioOutletSettlements, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <StudioOutletsIntl locale={locale}>
      <OutletSettlementsSection settlements={data} />
    </StudioOutletsIntl>,
  );
}

describe("OutletSettlementsSection", () => {
  it("shows outlet, week, the three amounts and the state", () => {
    mount({ available: true, accountNeeded: false, settlements: [settlement()] });
    expect(screen.getByRole("heading", { name: "Settlements" })).toBeInTheDocument();
    expect(screen.getByText("Corner kiosk")).toBeInTheDocument();
    expect(screen.getByText("7 Dec 2026 to 14 Dec 2026")).toBeInTheDocument();
    expect(screen.getByText("AUD $10.00")).toBeInTheDocument();
    expect(screen.getByText("AUD $5.00")).toBeInTheDocument();
    expect(screen.getByText("AUD $15.00")).toBeInTheDocument();
    expect(screen.getByText("Waiting for approval")).toBeInTheDocument();
    expect(screen.getByText(/test mode/)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Add payout details" })).not.toBeInTheDocument();
  });

  it("shows the reference when paid and the reason when failed", () => {
    mount({
      available: true,
      accountNeeded: false,
      settlements: [
        settlement({ state: "paid", transferRef: "tr_123" }),
        settlement({
          settlementId: "22222222-2222-4222-8222-222222222222",
          state: "failed",
          failureReason: "account_closed",
        }),
      ],
    });
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.getByText("Reference tr_123")).toBeInTheDocument();
    expect(screen.getByText("Failed, we will retry")).toBeInTheDocument();
    expect(screen.getByText("account_closed")).toBeInTheDocument();
  });

  it("links to payout details when an account is needed", () => {
    mount({
      available: true,
      accountNeeded: true,
      settlements: [settlement({ state: "account_needed" })],
    });
    expect(screen.getByRole("link", { name: "Add payout details" })).toHaveAttribute(
      "href",
      "/studio/billing",
    );
    expect(screen.getAllByText("Add payout details").length).toBeGreaterThan(1);
  });

  it("renders nothing while unavailable", () => {
    const { container } = mount({ available: false, accountNeeded: false, settlements: [] });
    expect(container).toBeEmptyDOMElement();
  });

  it("reads in Bahasa Indonesia", () => {
    mount({ available: true, accountNeeded: false, settlements: [settlement()] }, "id-ID");
    expect(screen.getByRole("heading", { name: "Penyelesaian" })).toBeInTheDocument();
    expect(screen.getByText("Menunggu persetujuan")).toBeInTheDocument();
  });

  it("sits under the outlets list as the screen's child", () => {
    render(
      <StudioOutletsIntl>
        <OutletsScreen available australian outlets={[]} businessId="b" canEdit={false}>
          <OutletSettlementsSection
            settlements={{ available: true, accountNeeded: false, settlements: [] }}
          />
        </OutletsScreen>
      </StudioOutletsIntl>,
    );
    expect(screen.getByText("No settlements yet")).toBeInTheDocument();
  });
});
