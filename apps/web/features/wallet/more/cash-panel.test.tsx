import "@testing-library/jest-dom/vitest";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { CashRequestView, WalletCashDetail } from "@yourtal/contracts/reward/wallet-cash";
import { createCashRequestAction } from "../wallet-plus-actions";
import { CashPanel } from "./cash-panel";
import { WalletExtrasIntl } from "./wallet-extras-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../wallet-plus-actions", () => ({ createCashRequestAction: vi.fn() }));
vi.mock("../wallet-terms-actions", () => ({
  loadWalletTermsAction: vi.fn().mockResolvedValue({
    ok: true,
    value: { published: true, version: "v1", features: [] },
  }),
  acceptWalletTermsAction: vi.fn().mockResolvedValue({
    ok: true,
    value: { published: true, version: "v1", features: [] },
  }),
}));

const detail: WalletCashDetail = {
  currency: "AUD",
  availableMinor: 1_250,
  pendingMinor: 300,
  minCashOutMinor: 1_000,
  minTopUpMinor: 500,
  maxTopUpMinor: 50_000,
  // Most cases below top up; OD-3's default (off) has its own case.
  topUpEnabled: true,
  simulated: true,
  requests: [
    {
      requestId: "00000000-0000-4000-8000-000000000a01",
      direction: "top_up",
      currency: "AUD",
      amountMinor: 2_000,
      state: "pending",
      identityCheck: "not_needed",
      createdAt: "2026-12-01T00:00:00.000Z",
      settledAt: null,
      payout: null,
    },
    {
      requestId: "00000000-0000-4000-8000-000000000a02",
      direction: "cash_out",
      currency: "AUD",
      amountMinor: 1_000,
      state: "paid",
      identityCheck: "passed",
      createdAt: "2026-12-03T00:00:00.000Z",
      settledAt: "2026-12-03T00:05:00.000Z",
      payout: null,
    },
  ],
  history: [],
} as unknown as WalletCashDetail;

type Payout = NonNullable<CashRequestView["payout"]>;

/** The demo detail with its cash-out moved onto the payout rail, at the given status. */
function onPayoutRail(payout: Payout): WalletCashDetail {
  return {
    ...detail,
    requests: detail.requests.map((r) =>
      r.direction === "cash_out"
        ? { ...r, state: payout.status === "failed" ? "refused" : "pending", payout }
        : r,
    ),
  };
}

function cashOutRow() {
  const row = screen
    .getAllByRole("listitem")
    .find((li) => li.textContent?.includes("Cash-out") || li.textContent?.includes("Tarik tunai"));
  return row!;
}

function mount(
  initialDirection: "top_up" | "cash_out" = "top_up",
  locale: "en-AU" | "id-ID" = "en-AU",
  shown: WalletCashDetail = detail,
  accountCard?: ReactNode,
) {
  return render(
    <WalletExtrasIntl locale={locale}>
      <CashPanel
        detail={shown}
        initialDirection={initialDirection}
        {...(accountCard === undefined ? {} : { accountCard })}
      />
    </WalletExtrasIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(createCashRequestAction).mockReset();
});

describe("CashPanel", () => {
  it("shows the balance, what is on hold and the requests, newest first", () => {
    mount();
    expect(screen.getByText("AUD $12.50")).toBeInTheDocument();
    expect(screen.getByText("AUD $3.00 on hold")).toBeInTheDocument();
    const rows = screen.getAllByRole("listitem").map((li) => li.textContent ?? "");
    expect(rows[0]).toContain("Cash-out AUD $10.00");
    expect(rows[0]).toContain("Done (demo payout)");
    expect(rows[0]).not.toContain("Paid");
    expect(rows[1]).toContain("Top up AUD $20.00");
    expect(rows[1]).toContain("Pending");
  });

  it("converts major units to minor units and asks the API to top up", async () => {
    vi.mocked(createCashRequestAction).mockResolvedValue({
      ok: true,
      value: { ...detail.requests[0]!, amountMinor: 1_500 } as CashRequestView,
    });
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Amount (AUD)"), "15");
    await user.click(screen.getByRole("button", { name: "Top up" }));
    await waitFor(() =>
      expect(createCashRequestAction).toHaveBeenCalledWith({
        direction: "top_up",
        amountMinor: 1_500,
      }),
    );
    expect(await screen.findByText("Top up of AUD $15.00 requested.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("states the minimum without calling the API", async () => {
    const user = userEvent.setup();
    mount("cash_out");
    expect(screen.getByText("From AUD $10.00. You have AUD $12.50 available.")).toBeInTheDocument();
    await user.type(screen.getByLabelText("Amount (AUD)"), "4");
    await user.click(screen.getByRole("button", { name: "Cash out" }));
    expect(screen.getByText("The least you can cash out is AUD $10.00.")).toBeInTheDocument();
    expect(createCashRequestAction).not.toHaveBeenCalled();
  });

  it("refuses more than is available before asking", async () => {
    const user = userEvent.setup();
    mount("cash_out");
    await user.type(screen.getByLabelText("Amount (AUD)"), "20");
    await user.click(screen.getByRole("button", { name: "Cash out" }));
    expect(screen.getByText("You only have AUD $12.50 to cash out.")).toBeInTheDocument();
  });

  it("explains the identity check in plain words and links to the account", async () => {
    vi.mocked(createCashRequestAction).mockResolvedValue({
      ok: false,
      code: "identity_check_required",
    });
    const user = userEvent.setup();
    mount("cash_out");
    await user.type(screen.getByLabelText("Amount (AUD)"), "10");
    await user.click(screen.getByRole("button", { name: "Cash out" }));
    expect(await screen.findByText(/We need to check it's you/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open your account" })).toHaveAttribute("href", "/me");
  });

  it("opens the wallet terms when the API asks for them, then asks to submit again", async () => {
    vi.mocked(createCashRequestAction).mockResolvedValue({ ok: false, code: "terms_not_accepted" });
    const user = userEvent.setup();
    mount("cash_out");
    await user.type(screen.getByLabelText("Amount (AUD)"), "10");
    await user.click(screen.getByRole("button", { name: "Cash out" }));
    expect(await screen.findByText("Before you continue")).toBeInTheDocument();
    await user.click(await screen.findByRole("button", { name: "I've read and accept" }));
    expect(
      await screen.findByText("Thanks, that's saved. Submit again to carry on."),
    ).toBeInTheDocument();
    expect(createCashRequestAction).toHaveBeenCalledTimes(1);
  });

  it("says something plain for an unknown failure", async () => {
    vi.mocked(createCashRequestAction).mockResolvedValue({ ok: false, code: "failed" });
    const user = userEvent.setup();
    mount();
    await user.type(screen.getByLabelText("Amount (AUD)"), "10");
    await user.click(screen.getByRole("button", { name: "Top up" }));
    expect(
      await screen.findByText("That didn't go through. Try again in a moment."),
    ).toBeInTheDocument();
  });

  it("never says simulated or test mode, in either language", () => {
    const { container, unmount } = mount();
    expect(container.textContent).not.toMatch(/simulat|test mode/i);
    unmount();
    const id = mount("top_up", "id-ID");
    expect(id.container.textContent).not.toMatch(/simulasi|uji coba/i);
    expect(screen.getByRole("button", { name: "Isi saldo" })).toBeInTheDocument();
  });

  it("marks demo cash with the Demo badge and its plain line", () => {
    mount();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText("Demo cash. It works everywhere in YourTal, but no real money moves."),
    ).toBeInTheDocument();
  });

  it("shows no badge when the cash is not a demo", () => {
    mount("top_up", "en-AU", { ...detail, simulated: false });
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.queryByText(/Demo cash/)).not.toBeInTheDocument();
  });

  it("says the payout is a demo once cash out is chosen, and not for a top up", () => {
    const payout = "Demo payout. Nothing is paid into a real bank account.";
    const { unmount } = mount("top_up");
    expect(screen.queryByText(payout)).not.toBeInTheDocument();
    unmount();
    mount("cash_out");
    expect(screen.getByText(payout)).toBeInTheDocument();
  });

  it("calls a settled demo cash-out done, never paid, and keeps Paid for real cash", () => {
    const { unmount } = mount("top_up", "en-AU");
    expect(screen.getByText("Done (demo payout)")).toBeInTheDocument();
    expect(screen.queryByText("Paid")).not.toBeInTheDocument();
    unmount();
    mount("top_up", "en-AU", { ...detail, simulated: false });
    expect(screen.getByText("Paid")).toBeInTheDocument();
    expect(screen.queryByText("Done (demo payout)")).not.toBeInTheDocument();
  });

  it("reads the demo lines in Bahasa Indonesia", () => {
    mount("cash_out", "id-ID");
    expect(screen.getByText("Selesai (penarikan demo)")).toBeInTheDocument();
    expect(
      screen.getByText("Penarikan demo. Tidak ada dana yang masuk ke rekening bank sungguhan."),
    ).toBeInTheDocument();
  });

  it("offers only cash out while top-up is switched off, whatever the link asked for", () => {
    mount("top_up", "en-AU", { ...detail, topUpEnabled: false });
    expect(screen.queryByRole("radio", { name: "Top up" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Top up" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cash out" })).toBeInTheDocument();
    expect(
      screen.queryByRole("radiogroup", { name: "What would you like to do?" }),
    ).not.toBeInTheDocument();
  });
  describe("cash-outs on the payout rail", () => {
    it.each([
      ["transfer_pending", null, "Requested"],
      ["payout_pending", "3456", "On its way"],
      ["paid", "3456", "Paid into •••3456"],
      ["failed", "3456", "Couldn't be paid. The money is back in your wallet."],
    ] as const)("reads %s as %s", (status, bankLast4, text) => {
      mount("cash_out", "en-AU", onPayoutRail({ status, bankLast4 }));
      const row = cashOutRow();
      expect(row).toHaveTextContent("Cash-out AUD $10.00");
      expect(within(row).getByText(text)).toBeInTheDocument();
      expect(row).not.toHaveTextContent("Done (demo payout)");
    });

    it("falls back gracefully when a paid payout has no last four", () => {
      mount("cash_out", "en-AU", onPayoutRail({ status: "paid", bankLast4: null }));
      expect(within(cashOutRow()).getByText("Paid into your bank account")).toBeInTheDocument();
    });

    it("reads each status in Bahasa Indonesia", () => {
      const { unmount } = mount(
        "cash_out",
        "id-ID",
        onPayoutRail({ status: "paid", bankLast4: "3456" }),
      );
      expect(within(cashOutRow()).getByText("Sudah masuk ke rekening •••3456")).toBeInTheDocument();
      unmount();
      const failed = mount(
        "cash_out",
        "id-ID",
        onPayoutRail({ status: "failed", bankLast4: "3456" }),
      );
      expect(
        within(cashOutRow()).getByText("Gagal dibayarkan. Dananya sudah kembali ke dompetmu."),
      ).toBeInTheDocument();
      failed.unmount();
      mount("cash_out", "id-ID", onPayoutRail({ status: "payout_pending", bankLast4: null }));
      expect(within(cashOutRow()).getByText("Sedang dikirim")).toBeInTheDocument();
    });

    it("keeps the book rail's wording when there is no payout", () => {
      mount("cash_out");
      expect(within(cashOutRow()).getByText("Done (demo payout)")).toBeInTheDocument();
    });

    it("points at the bank details card when the API wants an account first", async () => {
      vi.mocked(createCashRequestAction).mockResolvedValue({
        ok: false,
        code: "payout_account_needed",
      });
      const user = userEvent.setup();
      mount("cash_out", "en-AU", detail, <section id="payout-account">card</section>);
      await user.type(screen.getByLabelText("Amount (AUD)"), "10");
      await user.click(screen.getByRole("button", { name: "Cash out" }));
      expect(
        await screen.findByText("Add your bank details first, so we know where to pay you."),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Go to bank details" })).toHaveAttribute(
        "href",
        "#payout-account",
      );
      expect(screen.queryByRole("link", { name: "Open your account" })).not.toBeInTheDocument();
    });

    it("says the same in Bahasa Indonesia", async () => {
      vi.mocked(createCashRequestAction).mockResolvedValue({
        ok: false,
        code: "payout_account_needed",
      });
      const user = userEvent.setup();
      mount("cash_out", "id-ID");
      await user.type(screen.getByLabelText("Jumlah (AUD)"), "10");
      await user.click(screen.getByRole("button", { name: "Tarik tunai" }));
      expect(
        await screen.findByText(
          "Tambahkan dulu data rekening bankmu, supaya kami tahu ke mana dana dikirim.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Ke data rekening bank" })).toBeInTheDocument();
    });
  });

  it("shows the account card above the form when given one, and nothing when not", () => {
    const { unmount } = mount("cash_out", "en-AU", detail, <p>account card</p>);
    expect(screen.getByText("account card")).toBeInTheDocument();
    unmount();
    mount("cash_out");
    expect(screen.queryByText("account card")).not.toBeInTheDocument();
  });
});
