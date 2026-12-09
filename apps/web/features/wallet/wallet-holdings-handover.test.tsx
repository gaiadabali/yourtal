import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import demoEn from "@/messages/en-AU/demo.json";
import handoversEn from "@/messages/en-AU/handovers.json";
import type { WalletHolding, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import { WalletHoldingsSection } from "./wallet-holdings";
import { walletTestTranslator } from "./wallet-test-translator";

vi.mock("next-intl/server", () => ({ getTranslations: () => walletTestTranslator("en-AU") }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./handovers/handover-actions", () => ({
  requestPickupCodeAction: vi.fn(),
  claimHoldingAction: vi.fn(),
  confirmReceivedAction: vi.fn(),
}));

const NOW = Date.parse("2026-12-05T00:00:00.000Z");

const holding = (overrides: Partial<WalletHolding>): WalletHolding => ({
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
});

const holdings = (overrides: Partial<WalletHoldings>): WalletHoldings =>
  ({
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
  }) as WalletHoldings;

async function show(value: WalletHoldings) {
  const section = await WalletHoldingsSection({
    holdings: value,
    locale: "en-AU",
    nowMs: NOW,
    handoverAvatar: {
      name: "Brave Otter",
      email: { value: "brave.otter@spambank.example", simulated: false },
      poBox: null,
    },
  });
  return render(
    <NextIntlClientProvider locale="en-AU" messages={{ demo: demoEn, handovers: handoversEn }}>
      {section}
    </NextIntlClientProvider>,
  );
}

describe("WalletHoldingsSection handovers", () => {
  it("gives a freebie, a gift and a prize their ways to get it, and an entry none", async () => {
    await show(
      holdings({
        freebies: [holding({ handover: { methods: ["counter", "email"], claim: null } })],
        gifts: [
          holding({
            holdingId: "00000000-0000-4000-8000-000000000102",
            kind: "instant_gift",
            title: "Welcome gift",
            handover: { methods: ["counter"], claim: null },
          }),
        ],
        prizes: [
          holding({
            holdingId: "00000000-0000-4000-8000-000000000103",
            kind: "prize",
            title: "Weekend away",
            handover: { methods: ["post"], claim: null },
          }),
        ],
        entries: [
          holding({
            holdingId: "00000000-0000-4000-8000-000000000104",
            kind: "competition_entry",
            title: "Summer draw",
          }),
        ],
      }),
    );
    expect(screen.getByRole("button", { name: "Show at the counter: Free coffee" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Claim by email: Free coffee" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Show at the counter: Welcome gift" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Claim by post: Weekend away" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Summer draw/ })).not.toBeInTheDocument();
  });

  it("shows no handover controls while the switch is off (no handover on the holdings)", async () => {
    await show(holdings({ freebies: [holding({})] }));
    expect(screen.getByText("Free coffee")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /counter|Claim by/ })).not.toBeInTheDocument();
  });

  it("shows the claim state on the card in plain words", async () => {
    await show(
      holdings({
        freebies: [
          holding({
            handover: {
              methods: ["email"],
              claim: {
                holdingId: "00000000-0000-4000-8000-000000000101",
                method: "email",
                state: "sent",
                demoAddress: false,
                createdAt: "2026-12-02T00:00:00.000Z",
                sentAt: "2026-12-03T00:00:00.000Z",
                receivedAt: null,
              },
            },
          }),
        ],
      }),
    );
    const card = screen.getByText("Free coffee").closest("li")!;
    expect(within(card).getByText("On its way")).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: "I got it: Free coffee" })).toBeInTheDocument();
  });
});
