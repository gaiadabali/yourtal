import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ACCEPTED_TENDER,
  minor,
  OPEN_TENDER,
  TENDER_AWARD,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { acceptOfferAction } from "./tender-actions";
import { TenderAwardVoucher } from "./tender-award-voucher";
import { TenderOffers } from "./tender-offers";

vi.mock("./tender-actions", () => ({ acceptOfferAction: vi.fn(), postTenderAction: vi.fn() }));
const accept = vi.mocked(acceptOfferAction);

beforeEach(() => accept.mockReset());

describe("TenderOffers", () => {
  it("lists each offer with business, price, note and validity, lowest first", () => {
    renderOffers(<TenderOffers tender={OPEN_TENDER} />);
    const offers = screen.getAllByTestId("tender-offer");
    expect(offers).toHaveLength(3);
    expect(within(offers[0]!).getByText("Stride Sports")).toBeInTheDocument();
    expect(within(offers[0]!).getByText("AUD $99.00")).toBeInTheDocument();
    expect(within(offers[0]!).getByText("Last season's model, boxed.")).toBeInTheDocument();
    expect(within(offers[0]!).getByText(/Valid until/)).toBeInTheDocument();
    expect(within(offers[2]!).getByText("AUD $139.00")).toBeInTheDocument();
  });

  it("asks before accepting and does nothing until confirmed", async () => {
    renderOffers(<TenderOffers tender={OPEN_TENDER} />);
    const first = screen.getAllByTestId("tender-offer")[0]!;
    await userEvent.click(within(first).getByRole("button", { name: "Accept this offer" }));
    expect(accept).not.toHaveBeenCalled();
    expect(
      within(first).getByText("Accept Stride Sports's offer of AUD $99.00?"),
    ).toBeInTheDocument();
    expect(within(first).getByText(/No payment is taken/)).toBeInTheDocument();
    await userEvent.click(within(first).getByRole("button", { name: "Not yet" }));
    expect(within(first).getByRole("button", { name: "Accept this offer" })).toBeInTheDocument();
    expect(accept).not.toHaveBeenCalled();
  });

  it("accepts the confirmed offer and shows the simulated voucher it became", async () => {
    accept.mockResolvedValue({ ok: true, value: ACCEPTED_TENDER });
    renderOffers(<TenderOffers tender={OPEN_TENDER} />);
    const first = screen.getAllByTestId("tender-offer")[0]!;
    await userEvent.click(within(first).getByRole("button", { name: "Accept this offer" }));
    await userEvent.click(within(first).getByRole("button", { name: "Yes, accept" }));
    expect(accept).toHaveBeenCalledWith(
      OPEN_TENDER.tenderId,
      "9d2f0000-0000-4000-8000-000000000001",
    );
    expect(await screen.findByTestId("voucher-code")).toHaveTextContent("TND-7QK4-M2XF");
    expect(screen.getByText("Simulated voucher — no payment is taken")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Accept this offer" })).not.toBeInTheDocument();
  });

  it("words a refusal from the API's own code", async () => {
    accept.mockResolvedValue({ ok: false, code: "tender_bid_expired" });
    renderOffers(<TenderOffers tender={OPEN_TENDER} />);
    const first = screen.getAllByTestId("tender-offer")[0]!;
    await userEvent.click(within(first).getByRole("button", { name: "Accept this offer" }));
    await userEvent.click(within(first).getByRole("button", { name: "Yes, accept" }));
    expect(await screen.findByText("That offer has expired.")).toBeInTheDocument();
  });

  it("offers no accept button once the tender is no longer open", () => {
    renderOffers(<TenderOffers tender={{ ...OPEN_TENDER, state: "expired" }} />);
    expect(screen.queryByRole("button", { name: "Accept this offer" })).not.toBeInTheDocument();
  });

  it("says there are no offers yet", () => {
    renderOffers(<TenderOffers tender={{ ...OPEN_TENDER, offers: [] }} />);
    expect(screen.getByText(/No offers yet/)).toBeInTheDocument();
  });
});

describe("TenderAwardVoucher", () => {
  it("shows worth, code and the simulated label", () => {
    renderOffers(<TenderAwardVoucher award={TENDER_AWARD} region="AU" />);
    expect(screen.getByText("Worth AUD $99.00")).toBeInTheDocument();
    expect(screen.getByTestId("voucher-code")).toHaveTextContent("TND-7QK4-M2XF");
    expect(screen.getByText("Simulated voucher — no payment is taken")).toBeInTheDocument();
    expect(screen.getByText("Ready to use")).toBeInTheDocument();
  });

  it("formats rupiah without decimals", () => {
    renderOffers(
      <TenderAwardVoucher
        award={{ ...TENDER_AWARD, currency: "IDR", faceValueMinor: minor(150000) }}
        region="ID"
      />,
      "id-ID",
    );
    expect(screen.getByText(/Senilai Rp\s?150\.000/)).toBeInTheDocument();
    expect(
      screen.getByText("Voucher simulasi — tidak ada pembayaran yang dipotong"),
    ).toBeInTheDocument();
  });
});
