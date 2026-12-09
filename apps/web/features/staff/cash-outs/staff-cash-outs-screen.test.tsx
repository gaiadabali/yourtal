import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import type { StaffCashOutList } from "@yourtal/contracts/staff/cash-outs";
import { toMinorUnits } from "@yourtal/contracts/money";
import enStaff from "@/messages/en-AU/staff.json";
import idStaff from "@/messages/id-ID/staff.json";
import { StaffCashOutsScreen, type CashOutsT } from "./staff-cash-outs-screen";

const ROWS: StaffCashOutList = [
  {
    requestId: "11111111-1111-4111-8111-111111111111",
    userId: "member-one",
    currency: "AUD",
    amountMinor: toMinorUnits(5000),
    state: "paid",
    payoutStatus: "paid",
    failureCode: null,
    accountLast4: "0456",
  },
  {
    requestId: "22222222-2222-4222-8222-222222222222",
    userId: "member-two",
    currency: "AUD",
    amountMinor: toMinorUnits(2500),
    state: "paid",
    payoutStatus: "failed",
    failureCode: "account_closed",
    accountLast4: null,
  },
  {
    requestId: "33333333-3333-4333-8333-333333333333",
    userId: "member-three",
    currency: "AUD",
    amountMinor: toMinorUnits(1500),
    state: "pending",
    payoutStatus: null,
    failureCode: null,
    accountLast4: null,
  },
];

function t(locale: "en-AU" | "id-ID"): CashOutsT {
  return createTranslator({
    locale,
    messages: { staff: locale === "en-AU" ? enStaff : idStaff },
    namespace: "staff.cashOuts",
  }) as unknown as CashOutsT;
}

describe("StaffCashOutsScreen", () => {
  it("lists each cash-out with its amount, states, failure code and account", () => {
    render(<StaffCashOutsScreen rows={ROWS} state={undefined} locale="en-AU" t={t("en-AU")} />);
    expect(screen.getByRole("heading", { name: "Cash-outs" })).toBeInTheDocument();
    // The table and the small-screen cards are both rendered, so each value appears twice.
    expect(screen.getAllByText("AUD $50.00").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Paid out").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Failed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("account_closed").length).toBeGreaterThan(0);
    expect(screen.getAllByText("ending 0456").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Book entry, no payout").length).toBeGreaterThan(0);
    const table = screen.getAllByRole("table", { hidden: true })[0]!;
    expect(table.querySelectorAll("tbody tr")).toHaveLength(3);
  });

  it("marks the active filter and links the others", () => {
    render(<StaffCashOutsScreen rows={ROWS} state="pending" locale="en-AU" t={t("en-AU")} />);
    const nav = screen.getByRole("navigation", { name: "Request state" });
    expect(nav.querySelector('[aria-current="page"]')).toHaveTextContent("Pending");
    expect(nav.querySelector('a[href="/staff/cash-outs"]')).toHaveTextContent("All");
    expect(nav.querySelector('a[href="/staff/cash-outs?state=refused"]')).toHaveTextContent(
      "Refused",
    );
  });

  it("shows an empty state when there are no rows", () => {
    render(<StaffCashOutsScreen rows={[]} state={undefined} locale="en-AU" t={t("en-AU")} />);
    expect(screen.getByText("No cash-outs")).toBeInTheDocument();
    expect(screen.queryByRole("table", { hidden: true })).not.toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    render(<StaffCashOutsScreen rows={ROWS} state={undefined} locale="id-ID" t={t("id-ID")} />);
    expect(screen.getByRole("heading", { name: "Tarik tunai" })).toBeInTheDocument();
    expect(screen.getAllByText("berakhiran 0456").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Sudah dicairkan").length).toBeGreaterThan(0);
  });
});
