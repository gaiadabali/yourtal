import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { TermsAcceptSheet } from "./terms-accept-sheet";
import { acceptWalletTermsAction, loadWalletTermsAction } from "./wallet-terms-actions";
import { WalletExtrasIntl } from "./more/wallet-extras-test-i18n";

vi.mock("./wallet-terms-actions", () => ({
  loadWalletTermsAction: vi.fn(),
  acceptWalletTermsAction: vi.fn(),
}));

const acceptance = (published: boolean, version: string | null) => ({
  ok: true as const,
  value: { published, version, features: [{ feature: "cash_out" as const, accepted: false }] },
});

function mount(locale: "en-AU" | "id-ID" = "en-AU", onAccepted = vi.fn()) {
  render(
    <WalletExtrasIntl locale={locale}>
      <TermsAcceptSheet feature="cash_out" open onOpenChange={vi.fn()} onAccepted={onAccepted} />
    </WalletExtrasIntl>,
  );
  return onAccepted;
}

beforeEach(() => {
  vi.mocked(loadWalletTermsAction).mockReset();
  vi.mocked(acceptWalletTermsAction).mockReset();
});

describe("TermsAcceptSheet", () => {
  it("links the terms page and posts the version it showed", async () => {
    vi.mocked(loadWalletTermsAction).mockResolvedValue(acceptance(true, "2026-12-a"));
    vi.mocked(acceptWalletTermsAction).mockResolvedValue(acceptance(true, "2026-12-a"));
    const user = userEvent.setup();
    const onAccepted = mount();
    const link = await screen.findByRole("link", { name: /Read the wallet terms/ });
    expect(link).toHaveAttribute("href", "/au/wallet-terms");
    expect(screen.getByText("Version 2026-12-a")).toBeInTheDocument();
    expect(
      screen.getByText("To cash out, read and accept the wallet terms for cash-outs."),
    ).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "I've read and accept" }));
    await waitFor(() =>
      expect(acceptWalletTermsAction).toHaveBeenCalledWith("cash_out", "2026-12-a"),
    );
    await waitFor(() => expect(onAccepted).toHaveBeenCalled());
  });

  it("points Indonesian members at the /id page, in Indonesian", async () => {
    vi.mocked(loadWalletTermsAction).mockResolvedValue(acceptance(true, "2026-12-a"));
    mount("id-ID");
    const link = await screen.findByRole("link", { name: /Baca ketentuan dompet/ });
    expect(link).toHaveAttribute("href", "/id/wallet-terms");
    expect(screen.getByRole("button", { name: "Sudah saya baca dan saya setuju" })).toBeVisible();
  });

  it("reads the terms again when they changed between reading and accepting", async () => {
    vi.mocked(loadWalletTermsAction)
      .mockResolvedValueOnce(acceptance(true, "v1"))
      .mockResolvedValueOnce(acceptance(true, "v2"));
    vi.mocked(acceptWalletTermsAction).mockResolvedValue({
      ok: false,
      code: "terms_version_mismatch",
    });
    const user = userEvent.setup();
    const onAccepted = mount();
    await user.click(await screen.findByRole("button", { name: "I've read and accept" }));
    expect(
      await screen.findByText("The terms have just been updated. Read them again, then accept."),
    ).toBeInTheDocument();
    expect(screen.getByText("Version v2")).toBeInTheDocument();
    expect(onAccepted).not.toHaveBeenCalled();
  });

  it("offers no accept button while the terms are not published", async () => {
    vi.mocked(loadWalletTermsAction).mockResolvedValue(acceptance(false, null));
    mount();
    expect(
      await screen.findByText(
        "The wallet terms aren't available right now. Please try again later.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "I've read and accept" })).toBeNull();
  });
});
