import "@testing-library/jest-dom/vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { ReactElement } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enSpambank from "@/messages/en-AU/spambank.json";
import idSpambank from "@/messages/id-ID/spambank.json";
import { SenderAppealForm } from "./sender-appeal-form";
import { SenderPayInvoices } from "./sender-pay-invoices";
import * as actions from "./sender-pay-actions";

vi.mock("./sender-pay-actions", () => ({ payInvoiceAction: vi.fn(), fileAppealAction: vi.fn() }));

const invoices = [
  { ref: "SB-ABCDEFGHIJ", priceLabel: "$1.00", expiresLabel: "8 Dec 2026" },
  { ref: "SB-KLMNOPQRST", priceLabel: "$2.00", expiresLabel: "9 Dec 2026" },
];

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
  vi.mocked(actions.payInvoiceAction).mockReset();
  vi.mocked(actions.fileAppealAction).mockReset();
});

describe("the sender's pay buttons", () => {
  it("pays one invoice with a fresh url-safe key and says it was simulated", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.payInvoiceAction).mockResolvedValue("paid");
    renderIntl(
      <SenderPayInvoices domain="brand.com.au" sig={"s".repeat(22)} invoices={invoices} />,
    );
    await user.click(screen.getByRole("button", { name: "Pay $2.00 for invoice SB-KLMNOPQRST" }));
    expect(actions.payInvoiceAction).toHaveBeenCalledTimes(1);
    const [domain, sig, ref, key] = vi.mocked(actions.payInvoiceAction).mock.calls[0]!;
    expect([domain, ref]).toEqual(["brand.com.au", "SB-KLMNOPQRST"]);
    expect(sig).toHaveLength(22);
    expect(key).toMatch(/^[A-Za-z0-9_-]{16,64}$/);
    expect(await screen.findByText(/Payment recorded \(simulated\)/)).toBeInTheDocument();
    // The paid invoice has no button left; the other is untouched.
    expect(screen.queryByRole("button", { name: /SB-KLMNOPQRST/ })).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Pay $1.00 for invoice SB-ABCDEFGHIJ" }),
    ).toBeEnabled();
  });

  it("offers a retry with a new key after a failed payment", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.payInvoiceAction)
      .mockResolvedValueOnce("failed")
      .mockResolvedValueOnce("paid");
    renderIntl(
      <SenderPayInvoices domain="brand.com.au" sig={"s".repeat(22)} invoices={[invoices[0]!]} />,
    );
    const pay = () => screen.getByRole("button", { name: /^Pay \$1\.00/ });
    await user.click(pay());
    expect(
      await screen.findByText("The payment did not go through. Try again."),
    ).toBeInTheDocument();
    await user.click(pay());
    expect(await screen.findByText(/Payment recorded/)).toBeInTheDocument();
    const keys = vi.mocked(actions.payInvoiceAction).mock.calls.map((call) => call[3]);
    expect(new Set(keys).size).toBe(2);
  });

  it("reads in Bahasa Indonesia", () => {
    renderIntl(
      <SenderPayInvoices domain="brand.com.au" sig={"s".repeat(22)} invoices={[invoices[0]!]} />,
      "id-ID",
    );
    expect(
      screen.getByRole("button", { name: "Bayar $1.00 untuk faktur SB-ABCDEFGHIJ" }),
    ).toBeInTheDocument();
  });
});

describe("the sender's appeal form", () => {
  const sig = "s".repeat(22);

  it("checks the email and the reason before sending", async () => {
    const user = userEvent.setup();
    renderIntl(<SenderAppealForm domain="brand.com.au" sig={sig} />);
    await user.click(screen.getByRole("button", { name: "Send appeal" }));
    expect(screen.getByText("Enter a valid email address.")).toBeInTheDocument();
    expect(screen.getByText("Write at least 20 characters.")).toBeInTheDocument();
    expect(actions.fileAppealAction).not.toHaveBeenCalled();
  });

  it("files an appeal and confirms it", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.fileAppealAction).mockResolvedValue("filed");
    renderIntl(<SenderAppealForm domain="brand.com.au" sig={sig} />);
    await user.type(screen.getByLabelText("Contact email"), "ops@brand.com.au");
    await user.type(
      screen.getByLabelText("Why should the block be lifted?"),
      "We only send receipts people asked for, and we fixed our list.",
    );
    await user.click(screen.getByRole("button", { name: "Send appeal" }));
    expect(actions.fileAppealAction).toHaveBeenCalledWith(
      "brand.com.au",
      sig,
      "ops@brand.com.au",
      "We only send receipts people asked for, and we fixed our list.",
    );
    expect(await screen.findByText(/Appeal sent/)).toBeInTheDocument();
  });

  it("says so when the block was already lifted", async () => {
    const user = userEvent.setup();
    vi.mocked(actions.fileAppealAction).mockResolvedValue("not_blocked");
    renderIntl(<SenderAppealForm domain="brand.com.au" sig={sig} />);
    await user.type(screen.getByLabelText("Contact email"), "ops@brand.com.au");
    await user.type(
      screen.getByLabelText("Why should the block be lifted?"),
      "A reason that is comfortably long enough.",
    );
    await user.click(screen.getByRole("button", { name: "Send appeal" }));
    expect(await screen.findByText(/not blocked any more/)).toBeInTheDocument();
  });
});
