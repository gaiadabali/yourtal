import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { navigateTo } from "@/features/connect/connect-navigate";
import { startPayoutAccountLinkAction } from "../wallet-plus-actions";
import { PayoutAccountCard, type PayoutAccountCardProps } from "./payout-account-card";
import { WalletExtrasIntl } from "./wallet-extras-test-i18n";

vi.mock("@/features/connect/connect-navigate", () => ({ navigateTo: vi.fn() }));
vi.mock("../wallet-plus-actions", () => ({ startPayoutAccountLinkAction: vi.fn() }));

function mount(props: PayoutAccountCardProps, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <WalletExtrasIntl locale={locale}>
      <PayoutAccountCard {...props} />
    </WalletExtrasIntl>,
  );
}

beforeEach(() => {
  vi.mocked(navigateTo).mockReset();
  vi.mocked(startPayoutAccountLinkAction).mockReset();
});

describe("PayoutAccountCard", () => {
  it("offers to add bank details when there are none, with the demo bank line", () => {
    mount({ view: { state: "none", bankLast4: null } });
    expect(screen.getByRole("heading", { name: "Bank details" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Add bank details" })).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(
      screen.getByText("Use the demo bank details: BSB 110-000, account 000123456."),
    ).toBeInTheDocument();
  });

  it("asks to finish when the details are half done", () => {
    mount({ view: { state: "needs_details", bankLast4: null } });
    expect(
      screen.getByText("You started adding your bank details but didn't finish."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Finish your bank details" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add bank details" })).not.toBeInTheDocument();
  });

  it("shows the last four digits and an update link when ready", () => {
    mount({ view: { state: "ready", bankLast4: "3456" } });
    expect(
      screen.getByText("Cash-outs are paid into your bank account •••3456."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Update bank details" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Add bank details" })).not.toBeInTheDocument();
  });

  it("still reads well when ready without a last four", () => {
    mount({ view: { state: "ready", bankLast4: null } });
    expect(screen.getByText("Cash-outs are paid into your bank account.")).toBeInTheDocument();
    expect(screen.queryByText(/•••/)).not.toBeInTheDocument();
  });

  it("says plainly when the details could not be loaded, with no button", () => {
    mount({ view: null });
    expect(
      screen.getByText("We couldn't load your bank details. Refresh to try again."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("takes the browser to the processor's page", async () => {
    vi.mocked(startPayoutAccountLinkAction).mockResolvedValue({
      ok: true,
      value: { url: "https://connect.example/onboard/abc" },
    });
    const user = userEvent.setup();
    mount({ view: { state: "none", bankLast4: null } });
    await user.click(screen.getByRole("button", { name: "Add bank details" }));
    await waitFor(() =>
      expect(navigateTo).toHaveBeenCalledWith("https://connect.example/onboard/abc"),
    );
  });

  it("stays on the page and says so when the link cannot be made", async () => {
    vi.mocked(startPayoutAccountLinkAction).mockResolvedValue({
      ok: false,
      code: "provider_failed",
    });
    const user = userEvent.setup();
    mount({ view: { state: "none", bankLast4: null } });
    await user.click(screen.getByRole("button", { name: "Add bank details" }));
    expect(
      await screen.findByText("We couldn't open the bank details page. Try again in a moment."),
    ).toBeInTheDocument();
    expect(navigateTo).not.toHaveBeenCalled();
  });

  it("confirms the details on return when they are ready", () => {
    mount({ view: { state: "ready", bankLast4: "3456" }, returned: true });
    expect(screen.getByText("Bank details saved.")).toBeInTheDocument();
  });

  it("does not claim success on return when the details are not ready yet", () => {
    mount({ view: { state: "needs_details", bankLast4: null }, returned: true });
    expect(screen.queryByText("Bank details saved.")).not.toBeInTheDocument();
    expect(screen.getByText(/aren't confirmed yet/)).toBeInTheDocument();
  });

  it("shows no notice without a return", () => {
    mount({ view: { state: "ready", bankLast4: "3456" } });
    expect(screen.queryByText("Bank details saved.")).not.toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    const { unmount } = mount({ view: { state: "none", bankLast4: null } }, "id-ID");
    expect(screen.getByRole("button", { name: "Tambah rekening bank" })).toBeInTheDocument();
    expect(
      screen.getByText("Pakai data rekening demo: BSB 110-000, nomor rekening 000123456."),
    ).toBeInTheDocument();
    unmount();
    mount({ view: { state: "ready", bankLast4: "3456" }, returned: true }, "id-ID");
    expect(
      screen.getByText("Penarikan tunai dikirim ke rekening bank •••3456."),
    ).toBeInTheDocument();
    expect(screen.getByText("Data rekening tersimpan.")).toBeInTheDocument();
  });

  it("never says simulated or test, in either language", () => {
    const en = mount({ view: { state: "ready", bankLast4: "3456" }, returned: true });
    expect(en.container.textContent).not.toMatch(/simulat|test mode/i);
    en.unmount();
    const id = mount({ view: { state: "none", bankLast4: null } }, "id-ID");
    expect(id.container.textContent).not.toMatch(/simulasi|uji coba/i);
  });
});
