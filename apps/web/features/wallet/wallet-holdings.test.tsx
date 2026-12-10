import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import type { WalletHolding, WalletHoldings } from "@yourtal/contracts/reward/wallet-holdings";
import type { WalletActivity } from "@yourtal/contracts/reward/wallet-activity";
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

async function show(holdings: WalletHoldings, activity: WalletActivity | null = null) {
  const section = await WalletHoldingsSection({ holdings, locale, nowMs: NOW, activity });
  // The Demo badge reads the `demo` catalogue through next-intl; the rest uses the mocked server translator.
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ demo: locale === "en-AU" ? demoEn : demoId }}
    >
      {section}
    </NextIntlClientProvider>,
  );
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
    expect(screen.queryByText("Cash")).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Top up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Partner outlets" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Trades" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Prize vault" })).toBeInTheDocument();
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
    expect(screen.getByText("Bean Co points: 40")).toBeInTheDocument();
    expect(screen.getByText("Bean Club")).toBeInTheDocument();
  });

  it("puts the Demo badge on the cash card only, and only while there is cash", async () => {
    locale = "en-AU";
    const { unmount } = await show(empty());
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    unmount();
    await show(
      empty({
        cash: { simulated: true, currency: "AUD", availableMinor: 100, pendingMinor: 0 },
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText("Demo").closest("li")).toHaveTextContent("Cash");
  });

  it("shows cash in the region's currency with top up and cash-out, and no test wording", async () => {
    locale = "en-AU";
    const { container } = await show(
      empty({
        cash: {
          simulated: true,
          topUpEnabled: true,
          currency: "AUD",
          availableMinor: 1_250,
          pendingMinor: 300,
        },
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Cash")).toBeInTheDocument();
    expect(screen.getByText("AUD $12.50")).toBeInTheDocument();
    expect(screen.getByText("AUD $3.00 on hold")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Top up" })).toHaveAttribute(
      "href",
      "/wallet/cash?do=top_up",
    );
    expect(screen.getByRole("link", { name: "Cash out" })).toHaveAttribute(
      "href",
      "/wallet/cash?do=cash_out",
    );
    expect(screen.getByRole("link", { name: "Partner outlets" })).toHaveAttribute(
      "href",
      "/wallet/outlets",
    );
    expect(container.textContent).not.toMatch(/simulat|test balance/i);
  });

  it("leaves the Top up link out while top-up is switched off (OD-3)", async () => {
    locale = "en-AU";
    await show(
      empty({
        cash: { simulated: true, currency: "AUD", availableMinor: 1_250, pendingMinor: 0 },
      } as Partial<WalletHoldings>),
    );
    expect(screen.queryByRole("link", { name: "Top up" })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Cash out" })).toBeInTheDocument();
  });

  it("shows each holding's history newest first, cash lines signed, trades by avatar name", async () => {
    locale = "en-AU";
    const activity: WalletActivity = {
      items: [
        {
          type: "cash",
          kind: "top_up",
          currency: "AUD",
          amountMinor: 2_000,
          at: "2026-12-02T00:00:00.000Z",
        },
        {
          type: "cash",
          kind: "outlet_spend",
          currency: "AUD",
          amountMinor: -500,
          label: "Bean Co",
          at: "2026-12-04T00:00:00.000Z",
        },
        {
          type: "item",
          itemKind: "prize",
          event: "received",
          title: "Weekend away",
          quantity: 1,
          counterpartAvatar: "Brave Otter",
          at: "2026-12-03T00:00:00.000Z",
        },
      ],
    };
    const { container } = await show(
      empty({
        cash: { simulated: true, currency: "AUD", availableMinor: 1_500, pendingMinor: 0 },
      } as Partial<WalletHoldings>),
      activity,
    );
    const text = container.textContent ?? "";
    expect(text).toContain("−AUD $5.00");
    expect(text).toContain("Spent at Bean Co");
    expect(text.indexOf("Spent at Bean Co")).toBeLessThan(text.indexOf("+AUD $20.00"));
    expect(text).toContain("Received from Brave Otter");
    // Kinds with nothing to show say so, each in its own card.
    expect(screen.getAllByText("Nothing yet.").length).toBeGreaterThanOrEqual(4);
  });

  it("draws no history, and no false 'nothing yet', when the activity read failed", async () => {
    locale = "en-AU";
    await show(empty(), null);
    expect(screen.queryByText("History")).not.toBeInTheDocument();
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
        cash: {
          simulated: true,
          topUpEnabled: true,
          currency: "IDR",
          availableMinor: 0,
          pendingMinor: 0,
        },
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Isi dompetmu")).toBeInTheDocument();
    expect(screen.getByText("Uang tunai")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Isi saldo" })).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/simulasi|uji coba/i);
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText("Belum ada hadiah langsung.")).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/\bNo \w+ yet\b|Everything you hold/);
  });
});

describe("WalletHoldingsSection business points (WP3-T7)", () => {
  const demoPoints = {
    businessId: "biz-1",
    businessName: "Bean Co",
    programme: "Bean Club",
    points: 120,
    pointsLabel: "beans",
    memberRef: "YT-ABCDEFGH23",
    simulated: true,
  };

  it("reads '<Business> <label>: 120' with the Demo badge, the demo line and our member number", async () => {
    locale = "en-AU";
    const { container } = await show(
      empty({ businessPoints: [demoPoints] } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Bean Co beans: 120")).toBeInTheDocument();
    expect(screen.getByText("Your avatar's member number: YT-ABCDEFGH23")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText("Demo points. They show how a business's points are added for you."),
    ).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/simulat|staging|fake|test mode/i);
  });

  it("asks for nothing: no input, form or link in the row", async () => {
    locale = "en-AU";
    await show(empty({ businessPoints: [demoPoints] } as Partial<WalletHoldings>));
    const row = screen.getByText("Bean Co beans: 120").closest("li")!;
    expect(row.querySelector("input, textarea, select, button, form, a")).toBeNull();
    expect(row.textContent).not.toMatch(/loyalty number|enter your|link your/i);
  });

  it("calls them 'points' when the scheme has no label, and shows no number or badge without an account", async () => {
    locale = "en-AU";
    await show(
      empty({
        businessPoints: [
          { businessId: "biz-1", businessName: "Bean Co", programme: "Bean Club", points: 40 },
        ],
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Bean Co points: 40")).toBeInTheDocument();
    expect(screen.queryByText(/member number/i)).not.toBeInTheDocument();
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
  });

  it("speaks Indonesian", async () => {
    locale = "id-ID";
    await show(
      empty({
        region: "ID",
        businessPoints: [{ ...demoPoints, pointsLabel: undefined }],
      } as Partial<WalletHoldings>),
    );
    expect(screen.getByText("Bean Co poin: 120")).toBeInTheDocument();
    expect(screen.getByText("Nomor anggota avatarmu: YT-ABCDEFGH23")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText("Poin demo. Ini contoh cara poin bisnis ditambahkan untukmu."),
    ).toBeInTheDocument();
  });
});
