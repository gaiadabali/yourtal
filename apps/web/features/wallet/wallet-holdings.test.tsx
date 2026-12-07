import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import type { WalletHolding, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import { WalletHoldingsSection } from "./wallet-holdings";
import { walletTestTranslator } from "./wallet-test-translator";

let locale: "en-AU" | "id-ID" = "en-AU";
vi.mock("next-intl/server", () => ({ getTranslations: () => walletTestTranslator(locale) }));

const NOW = Date.parse("2026-12-05T00:00:00.000Z");

function empty(overrides: Partial<WalletHoldings> = {}): WalletHoldings {
  return {
    region: "AU",
    points: { availablePoints: 0, pendingPoints: 0 },
    cash: null,
    vouchers: { items: [], hasMore: false },
    businessPoints: [],
    freebies: [],
    prizes: [],
    entries: [],
    gifts: [],
    ...overrides,
  } as WalletHoldings;
}

function holding(overrides: Partial<WalletHolding>): WalletHolding {
  return {
    holdingId: "00000000-0000-4000-8000-000000000101",
    kind: "freebie",
    title: "Free coffee",
    businessId: "biz-1",
    businessName: "Bean Co",
    quantity: 1,
    state: "ready",
    earnedAt: "2026-12-01T00:00:00.000Z",
    expiresAt: "2026-12-20T00:00:00.000Z",
    campaignId: null,
    ...overrides,
  };
}

async function show(holdings: WalletHoldings) {
  return render(<>{await WalletHoldingsSection({ holdings, locale, nowMs: NOW })}</>);
}

describe("WalletHoldingsSection (en-AU)", () => {
  it("gives every kind its own empty state, and leaves cash out when it is off", async () => {
    locale = "en-AU";
    await show(empty());
    for (const text of [
      "No vouchers yet.",
      "No loyalty points from businesses yet.",
      "No freebies yet.",
      "No prizes yet.",
      "No competition entries yet.",
      "No instant gifts yet.",
    ]) {
      expect(screen.getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByText("Cash rewards")).not.toBeInTheDocument();
  });

  it("lists what is held, with business, quantity, expiry and state", async () => {
    locale = "en-AU";
    await show(
      empty({
        freebies: [holding({})],
        entries: [
          holding({
            holdingId: "00000000-0000-4000-8000-000000000102",
            kind: "competition_entry",
            title: "Summer draw",
            quantity: 3,
            expiresAt: null,
          }),
        ],
        prizes: [
          holding({
            holdingId: "00000000-0000-4000-8000-000000000103",
            kind: "prize",
            title: "Weekend away",
            state: "used",
          }),
        ],
        businessPoints: [
          { businessId: "biz-1", businessName: "Bean Co", programme: "Bean Club", points: 40 },
        ] as WalletHoldings["businessPoints"],
      }),
    );
    expect(screen.getByText("Free coffee")).toBeInTheDocument();
    expect(screen.getByText(/From Bean Co · Use by/)).toBeInTheDocument();
    expect(screen.getByText("Summer draw × 3")).toBeInTheDocument();
    expect(screen.getByText("From Bean Co · Used")).toBeInTheDocument();
    expect(screen.getByText("Bean Club · Bean Co")).toBeInTheDocument();
  });

  it("shows simulated cash as a test balance in the region's currency", async () => {
    locale = "en-AU";
    await show(
      empty({
        cash: { simulated: true, currency: "AUD", availableMinor: 1_250, pendingMinor: 300 },
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Cash rewards")).toBeInTheDocument();
    expect(screen.getByText("Test balance")).toBeInTheDocument();
    expect(screen.getByText("$12.50")).toBeInTheDocument();
    expect(screen.getByText("$3.00 on hold")).toBeInTheDocument();
  });

  it("never uses the banned money words", async () => {
    locale = "en-AU";
    const { container } = await show(
      empty({
        cash: { simulated: true, currency: "AUD", availableMinor: 0, pendingMinor: 0 },
      } as Partial<WalletHoldings>),
    );
    expect(container.textContent).not.toMatch(/get paid|money|income/i);
  });
});

describe("WalletHoldingsSection (id-ID)", () => {
  it("speaks Indonesian throughout, with an empty state per kind", async () => {
    locale = "id-ID";
    const { container } = await show(
      empty({
        region: "ID",
        cash: { simulated: true, currency: "IDR", availableMinor: 0, pendingMinor: 0 },
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Isi dompetmu")).toBeInTheDocument();
    expect(screen.getByText("Belum ada reward tunai.")).toBeInTheDocument();
    expect(screen.getByText("Belum ada hadiah langsung.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bNo \w+ yet\b|Everything you hold/);
  });
});
