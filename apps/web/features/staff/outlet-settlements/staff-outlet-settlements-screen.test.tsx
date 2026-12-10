import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { StaffOutletSettlement } from "@yourtal/contracts/reward/outlet-settlement";
import { toMinorUnits } from "@yourtal/contracts/money";
import enStaff from "@/messages/en-AU/staff.json";
import idStaff from "@/messages/id-ID/staff.json";
import { approveOutletSettlementAction } from "./staff-outlet-settlements-actions";
import { StaffOutletSettlementsScreen } from "./staff-outlet-settlements-screen";

vi.mock("./staff-outlet-settlements-actions", () => ({ approveOutletSettlementAction: vi.fn() }));
const approve = vi.mocked(approveOutletSettlementAction);

function row(overrides: Partial<StaffOutletSettlement> = {}): StaffOutletSettlement {
  return {
    settlementId: "11111111-1111-4111-8111-111111111111",
    businessId: "b0000000-0000-4000-8000-000000000001",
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

const ROWS = [
  row(),
  row({
    settlementId: "22222222-2222-4222-8222-222222222222",
    outletName: "Harbour cafe",
    state: "paid",
    transferRef: "tr_123",
  }),
  row({
    settlementId: "33333333-3333-4333-8333-333333333333",
    outletName: "Lane bakery",
    state: "failed",
    failureReason: "account_closed",
  }),
];

function mount(
  rows: readonly StaffOutletSettlement[],
  state?: StaffOutletSettlement["state"],
  locale: "en-AU" | "id-ID" = "en-AU",
) {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ staff: locale === "en-AU" ? enStaff : idStaff }}
    >
      <StaffOutletSettlementsScreen rows={rows} state={state} />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => approve.mockReset());

describe("StaffOutletSettlementsScreen", () => {
  it("lists settlements with week, amounts, state and an Approve button only where it applies", () => {
    mount(ROWS);
    expect(screen.getByRole("heading", { name: "Outlet settlements" })).toBeInTheDocument();
    expect(screen.getAllByText("b0000000").length).toBeGreaterThan(0);
    expect(screen.getAllByText("AUD $10.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("AUD $15.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("7 Dec 2026 to 14 Dec 2026").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Ref tr_123").length).toBeGreaterThan(0);
    expect(screen.getAllByText("account_closed").length).toBeGreaterThan(0);
    expect(
      screen.getAllByRole("button", { name: "Approve the settlement for Corner kiosk" }).length,
    ).toBeGreaterThan(0);
    expect(screen.queryByRole("button", { name: /Harbour cafe/ })).not.toBeInTheDocument();
    expect(
      screen.getAllByRole("button", { name: "Approve the settlement for Lane bakery" }).length,
    ).toBeGreaterThan(0);
  });

  it("marks the active filter and links the others", () => {
    mount(ROWS, "failed");
    const nav = screen.getByRole("navigation", { name: "Settlement state" });
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent("Failed");
    expect(nav.querySelector('a[href="/staff/outlet-settlements"]')).toHaveTextContent("All");
    expect(nav.querySelector('a[href="/staff/outlet-settlements?state=open"]')).toHaveTextContent(
      "Open",
    );
  });

  it("approves a row: disables while it runs, then shows the updated row", async () => {
    let finish: (
      value: Awaited<ReturnType<typeof approveOutletSettlementAction>>,
    ) => void = () => {};
    approve.mockReturnValue(new Promise((resolve) => (finish = resolve)));
    const user = userEvent.setup();
    mount([row()]);
    const button = screen.getAllByRole("button", { name: /Approve the settlement/ })[0]!;
    await user.click(button);
    expect(approve).toHaveBeenCalledWith("11111111-1111-4111-8111-111111111111");
    await waitFor(() => expect(button).toBeDisabled());
    finish({
      ok: true,
      settlement: row({ state: "approved", approvedAt: "2026-12-10T01:00:00.000Z" }),
    });
    await waitFor(() => expect(screen.getAllByText("Approved").length).toBeGreaterThan(0));
    expect(
      screen.queryByRole("button", { name: /Approve the settlement/ }),
    ).not.toBeInTheDocument();
  });

  it("shows a refused approval inline", async () => {
    approve.mockResolvedValueOnce({ ok: false, status: 409, code: "feature_off" });
    const user = userEvent.setup();
    mount([row()]);
    await user.click(screen.getAllByRole("button", { name: /Approve the settlement/ })[0]!);
    const alerts = await screen.findAllByRole("alert");
    expect(within(alerts[0]!).getByText(/switched off/)).toBeInTheDocument();
    approve.mockResolvedValueOnce({ ok: false, status: 403, code: "forbidden" });
    await user.click(screen.getAllByRole("button", { name: /Approve the settlement/ })[0]!);
    expect(
      (await screen.findAllByText("Only finance can approve settlements.")).length,
    ).toBeGreaterThan(0);
  });

  it("shows an empty state and reads in Bahasa Indonesia", () => {
    const { unmount } = mount([]);
    expect(screen.getByText("No settlements")).toBeInTheDocument();
    unmount();
    mount(ROWS, undefined, "id-ID");
    expect(screen.getByRole("heading", { name: "Penyelesaian outlet" })).toBeInTheDocument();
    expect(
      screen.getAllByText("Disetujui").length + screen.getAllByText("Sudah dibayar").length,
    ).toBeGreaterThan(0);
  });
});
