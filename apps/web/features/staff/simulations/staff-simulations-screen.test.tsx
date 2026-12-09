import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { createTranslator } from "next-intl";
import type { StaffSimulations } from "@yourtal/contracts/staff/simulations";
import enStaff from "@/messages/en-AU/staff.json";
import idStaff from "@/messages/id-ID/staff.json";
import { StaffSimulationsScreen, type SimulationsT } from "./staff-simulations-screen";

const DATA: StaffSimulations = {
  appEnv: "staging",
  legs: [
    {
      id: "wallet_cash",
      switchName: "REWARD_CASH_SIM_ENABLED",
      mode: "on",
      simulated: true,
      realNeeds: ["legal_position", "cash_ledger_project"],
    },
    {
      id: "avatar_email",
      switchName: "EMAIL_DRIVER",
      mode: "live",
      simulated: false,
      realNeeds: [],
    },
    {
      id: "loyalty_credit",
      switchName: "LOYALTY_PARTNER_DRIVER",
      mode: "record_only",
      simulated: false,
      realNeeds: ["loyalty_signed_event", "loyalty_ack_endpoint", "loyalty_business_agreement"],
    },
  ],
};

function t(locale: "en-AU" | "id-ID"): SimulationsT {
  return createTranslator({
    locale,
    messages: { staff: locale === "en-AU" ? enStaff : idStaff },
    namespace: "staff.simulations",
  }) as unknown as SimulationsT;
}

describe("StaffSimulationsScreen", () => {
  it("lists each leg with its switch, mode, member effect and what going real needs", () => {
    render(<StaffSimulationsScreen data={DATA} t={t("en-AU")} />);
    expect(screen.getByRole("heading", { name: "Simulations" })).toBeInTheDocument();
    expect(screen.getByText("Environment: staging")).toBeInTheDocument();
    // The table and the small-screen cards are both rendered, so each value appears twice.
    expect(screen.getAllByText("Wallet cash (earn, balance, spend, sell)").length).toBeGreaterThan(
      0,
    );
    expect(screen.getAllByText("REWARD_CASH_SIM_ENABLED").length).toBeGreaterThan(0);
    expect(screen.getAllByText("On").length).toBeGreaterThan(0);
    expect(screen.getAllByText("See demo money or contacts (Demo badge)").length).toBeGreaterThan(
      0,
    );
    expect(
      screen.getAllByText(
        "A separate project to move the cash liability into the Go ledger, with reserve backing.",
      ).length,
    ).toBeGreaterThan(0);
    expect(screen.getAllByText("Avatar email").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Live").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Nothing demo from this leg").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Nothing more").length).toBeGreaterThan(0);
  });

  it("has a table with one row per leg", () => {
    render(<StaffSimulationsScreen data={DATA} t={t("en-AU")} />);
    const table = screen.getAllByRole("table", { hidden: true })[0]!;
    expect(table.querySelectorAll("tbody tr")).toHaveLength(3);
  });

  it("lists business loyalty points with its mode and what going real needs, in both languages", () => {
    render(<StaffSimulationsScreen data={DATA} t={t("en-AU")} />);
    expect(screen.getAllByText("Business loyalty points").length).toBeGreaterThan(0);
    expect(screen.getAllByText("LOYALTY_PARTNER_DRIVER").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Reference only (no balance kept)").length).toBeGreaterThan(0);
    expect(
      screen.getAllByText("An endpoint where the business acknowledges each credit.").length,
    ).toBeGreaterThan(0);
  });

  it("reads loyalty in Bahasa Indonesia", () => {
    render(<StaffSimulationsScreen data={DATA} t={t("id-ID")} />);
    expect(screen.getAllByText("Poin loyalti bisnis").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Hanya referensi (tanpa saldo)").length).toBeGreaterThan(0);
  });

  it("reads in Bahasa Indonesia", () => {
    render(<StaffSimulationsScreen data={DATA} t={t("id-ID")} />);
    expect(screen.getByRole("heading", { name: "Simulasi" })).toBeInTheDocument();
    expect(screen.getAllByText("Email avatar").length).toBeGreaterThan(0);
  });
});
