import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MemberReachOverview, MemberSenders } from "@yourtal/contracts/spambank/reach";
import enSpambank from "@/messages/en-AU/spambank.json";
import idSpambank from "@/messages/id-ID/spambank.json";
import * as actions from "./reach-actions";
import { ReachScreen } from "./reach-screen";

vi.mock("./reach-actions", () => ({
  setReachPriceAction: vi.fn(),
  voteToBlockAction: vi.fn(),
  withdrawVoteAction: vi.fn(),
}));

const overview = (patch: Partial<MemberReachOverview> = {}): MemberReachOverview => ({
  enabled: true,
  simulated: true,
  rule: {
    currency: "AUD",
    defaultMinor: 100,
    minMinor: 50,
    maxMinor: 5000,
    invoiceTtlHours: 72,
    blockThreshold: 10,
    privacyFloor: 10,
  },
  priceMinor: 100,
  priceIsDefault: true,
  earnings: { currency: "AUD", totalMinor: 350, paidInvoices: 2 },
  invoices: [
    {
      ref: "SB-ABCDEFGHIJ",
      senderDomain: "brightbrews.com.au",
      currency: "AUD",
      amountMinor: 100,
      status: "paid",
      issuedAt: "2026-12-01T01:00:00Z",
      expiresAt: "2026-12-04T01:00:00Z",
      paidAt: "2026-12-02T01:00:00Z",
      released: true,
    },
    {
      ref: "SB-KLMNOPQRST",
      senderDomain: "dealsdaily.example",
      currency: "AUD",
      amountMinor: 100,
      status: "open",
      issuedAt: "2026-12-05T01:00:00Z",
      expiresAt: "2026-12-08T01:00:00Z",
      paidAt: null,
      released: false,
    },
  ],
  ...patch,
});

const senders: MemberSenders = {
  privacyFloor: 10,
  votesLeftToday: 3,
  items: [
    {
      senderDomain: "dealsdaily.example",
      status: "watch",
      myVote: false,
      votes: null,
      lastSeenAt: "2026-12-05T01:00:00Z",
    },
    {
      senderDomain: "loudnews.example",
      status: "blocked",
      myVote: true,
      votes: 14,
      lastSeenAt: "2026-12-03T01:00:00Z",
    },
  ],
};

function renderIntl(ui: ReactElement, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ spambank: locale === "id-ID" ? idSpambank : enSpambank }}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(actions.setReachPriceAction).mockReset();
  vi.mocked(actions.voteToBlockAction).mockReset();
  vi.mocked(actions.withdrawVoteAction).mockReset();
});

describe("Pay to reach: member screen", () => {
  it("shows the price, the simulated earnings and the invoices", () => {
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    expect(screen.getByRole("heading", { level: 1, name: "Pay to reach" })).toBeInTheDocument();
    expect(screen.getByTestId("reach-current-price")).toHaveTextContent("Your price: $1.00");
    expect(screen.getByText("Default price")).toBeInTheDocument();
    expect(screen.getByTestId("reach-earnings")).toHaveTextContent("$3.50");
    expect(screen.getByTestId("reach-earnings")).toHaveTextContent("2 paid messages");
    expect(
      screen.getAllByText("Simulated for now: these earnings are not real and cannot be withdrawn.")
        .length,
    ).toBeGreaterThan(0);
    const table = screen.getAllByRole("table", { hidden: true })[0]!;
    expect(table).toHaveTextContent("brightbrews.com.au");
    expect(table).toHaveTextContent("Moved to your inbox");
    expect(table).toHaveTextContent("Waiting for payment");
  });

  it("saves a typed price as integer minor units", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.setReachPriceAction).mockResolvedValue({
      ok: true,
      data: overview({ priceMinor: 250, priceIsDefault: false }),
    });
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    const input = screen.getByLabelText("Price (AUD)");
    await user.clear(input);
    await user.type(input, "2.50");
    await user.click(screen.getByRole("button", { name: "Save price" }));
    expect(actions.setReachPriceAction).toHaveBeenCalledWith(250);
    expect(await screen.findByText("Price saved.")).toBeInTheDocument();
    expect(screen.getByTestId("reach-current-price")).toHaveTextContent("Your price: $2.50");
    expect(screen.queryByText("Default price")).not.toBeInTheDocument();
  });

  it("will not send a price outside the range", async () => {
    const user = userEvent.setup();
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    const input = screen.getByLabelText("Price (AUD)");
    await user.clear(input);
    await user.type(input, "0.10");
    expect(screen.getByText("The lowest price is $0.50.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Save price" })).toBeDisabled();
    await user.clear(input);
    await user.type(input, "99");
    expect(screen.getByText("The highest price is $50.00.")).toBeInTheDocument();
    expect(actions.setReachPriceAction).not.toHaveBeenCalled();
  });

  it("works in whole rupiah for an Indonesian member", async () => {
    const user = userEvent.setup();
    const idr = overview({
      rule: {
        currency: "IDR",
        defaultMinor: 1500,
        minMinor: 500,
        maxMinor: 50_000,
        invoiceTtlHours: 72,
        blockThreshold: 10,
        privacyFloor: 10,
      },
      priceMinor: 1500,
      earnings: { currency: "IDR", totalMinor: 4500, paidInvoices: 3 },
      invoices: [],
    });
    vi.mocked(actions.setReachPriceAction).mockResolvedValue({ ok: true, data: idr });
    renderIntl(<ReachScreen initial={idr} senders={senders} />, "id-ID");
    expect(
      screen.getByRole("heading", { level: 1, name: "Bayar untuk menjangkau" }),
    ).toBeInTheDocument();
    const input = screen.getByLabelText("Harga (IDR)");
    expect(input).toHaveValue("1500");
    await user.clear(input);
    await user.type(input, "2000");
    await user.click(screen.getByRole("button", { name: "Simpan harga" }));
    expect(actions.setReachPriceAction).toHaveBeenCalledWith(2000);
  });

  it("words a floored vote count as 'fewer than', never a number", () => {
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    const list = screen.getByTestId("reach-senders");
    const watched = within(list)
      .getByText(/dealsdaily\.example/)
      .closest("li")!;
    expect(watched).toHaveTextContent("Fewer than 10 votes");
    const blocked = within(list)
      .getByText(/loudnews\.example/)
      .closest("li")!;
    expect(blocked).toHaveTextContent("14 votes");
    expect(blocked).toHaveTextContent("Blocked");
    expect(screen.getByTestId("reach-votes-left")).toHaveTextContent("3 votes left today");
  });

  it("votes to block, then withdraws, and keeps the votes-left count honest", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.voteToBlockAction).mockResolvedValue({
      ok: true,
      data: { senderDomain: "dealsdaily.example", myVote: true, status: "watch", votes: null },
    });
    vi.mocked(actions.withdrawVoteAction).mockResolvedValue({
      ok: true,
      data: { senderDomain: "dealsdaily.example", myVote: false, status: "watch", votes: null },
    });
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    await user.click(screen.getByRole("button", { name: "Vote to block dealsdaily.example" }));
    expect(actions.voteToBlockAction).toHaveBeenCalledWith("dealsdaily.example");
    const row = within(screen.getByTestId("reach-senders"))
      .getByText(/dealsdaily\.example/)
      .closest("li")!;
    await waitFor(() => expect(row).toHaveTextContent("You voted to block"));
    expect(screen.getByTestId("reach-votes-left")).toHaveTextContent("2 votes left today");
    await user.click(
      screen.getByRole("button", { name: "Withdraw your vote on dealsdaily.example" }),
    );
    expect(actions.withdrawVoteAction).toHaveBeenCalledWith("dealsdaily.example");
    await waitFor(() =>
      expect(screen.getByTestId("reach-votes-left")).toHaveTextContent("3 votes left today"),
    );
  });

  it("explains a refused vote in words", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.voteToBlockAction).mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 429, code: "daily_vote_limit", message: "x" },
    });
    renderIntl(<ReachScreen initial={overview()} senders={senders} />);
    await user.click(screen.getByRole("button", { name: "Vote to block dealsdaily.example" }));
    expect(
      await screen.findByText("You've used today's votes. Try again tomorrow."),
    ).toBeInTheDocument();
  });

  it("disables voting when no votes are left", () => {
    renderIntl(<ReachScreen initial={overview()} senders={{ ...senders, votesLeftToday: 0 }} />);
    expect(screen.getByRole("button", { name: "Vote to block dealsdaily.example" })).toBeDisabled();
  });

  it("keeps working when only the senders read failed", () => {
    renderIntl(<ReachScreen initial={overview()} senders={null} />);
    expect(screen.getByText(/Couldn't load your senders/)).toBeInTheDocument();
    expect(screen.getByLabelText("Price (AUD)")).toBeInTheDocument();
  });
});
