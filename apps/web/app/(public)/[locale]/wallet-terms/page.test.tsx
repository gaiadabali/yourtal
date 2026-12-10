import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

const { getPublicWalletTerms } = vi.hoisted(() => ({ getPublicWalletTerms: vi.fn() }));
vi.mock("@/features/wallet/wallet-terms-data", () => ({ getPublicWalletTerms }));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
}));

import WalletTermsPage, { generateMetadata } from "./page";

const params = (locale: string) => ({ params: Promise.resolve({ locale }) });

beforeEach(() => getPublicWalletTerms.mockReset());

describe("/[locale]/wallet-terms (WP1-T9, OD-5)", () => {
  it("is a 404 while the terms are unpublished", async () => {
    getPublicWalletTerms.mockResolvedValue({ published: false, version: null });
    await expect(WalletTermsPage(params("au"))).rejects.toThrow("NEXT_NOT_FOUND");
  });

  it("shows a clearly marked placeholder, never invented terms, once published", async () => {
    getPublicWalletTerms.mockResolvedValue({ published: true, version: "2026-12-a" });
    render(await WalletTermsPage(params("au")));
    expect(screen.getByRole("heading", { level: 1, name: "Wallet terms" })).toBeInTheDocument();
    expect(
      screen.getByText("Placeholder: the legal team's approved terms replace this text."),
    ).toBeInTheDocument();
    expect(screen.getByText("Version 2026-12-a")).toBeInTheDocument();
  });

  it("is written in Indonesian for /id", async () => {
    getPublicWalletTerms.mockResolvedValue({ published: true, version: "2026-12-a" });
    render(await WalletTermsPage(params("id")));
    expect(screen.getByRole("heading", { level: 1, name: "Ketentuan dompet" })).toBeInTheDocument();
    expect(screen.getByText("Versi 2026-12-a")).toBeInTheDocument();
  });

  it("keeps a placeholder out of search results", async () => {
    expect((await generateMetadata(params("au"))).robots).toEqual({ index: false });
  });
});
