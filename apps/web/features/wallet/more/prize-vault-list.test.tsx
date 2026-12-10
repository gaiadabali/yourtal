import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { VaultPrize } from "@yourtal/contracts/reward/prize-vault";
import { claimPrizeAction } from "../wallet-plus-actions";
import { PrizeVaultList } from "./prize-vault-list";
import { WalletExtrasIntl } from "./wallet-extras-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("../wallet-plus-actions", () => ({ claimPrizeAction: vi.fn() }));

function prize(overrides: Partial<VaultPrize>): VaultPrize {
  return {
    holdingId: "00000000-0000-4000-8000-000000000f01",
    title: "Weekend away",
    businessName: "Bean Co",
    step: "to_claim",
    state: "ready",
    earnedAt: "2026-12-01T00:00:00.000Z",
    claimBy: "2026-12-20T00:00:00.000Z",
    daysLeft: 13,
    simulated: false,
    ...overrides,
  };
}

function mount(prizes: VaultPrize[], locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <WalletExtrasIntl locale={locale}>
      <PrizeVaultList prizes={prizes} />
    </WalletExtrasIntl>,
  );
}

beforeEach(() => {
  refresh.mockReset();
  vi.mocked(claimPrizeAction).mockReset();
});

describe("PrizeVaultList", () => {
  it("says so when there are no prizes", () => {
    mount([]);
    expect(screen.getByText("No prizes yet.")).toBeInTheDocument();
  });

  it("shows the steps with the current one marked, the claim-by date and the days left", () => {
    mount([prize({})]);
    const steps = screen.getByRole("list", { name: "Claim steps" });
    expect(
      within(steps)
        .getByText(/To claim/)
        .closest("li"),
    ).toHaveAttribute("aria-current", "step");
    expect(
      within(steps)
        .getByText(/With the business/)
        .closest("li"),
    ).not.toHaveAttribute("aria-current");
    expect(screen.getByText(/Claim by 20 Dec · 13 days left to claim/)).toBeInTheDocument();
    expect(screen.getByText("From Bean Co")).toBeInTheDocument();
  });

  it("marks a prize from a demo draw, and only that one", () => {
    mount([
      prize({ simulated: true }),
      prize({ holdingId: "00000000-0000-4000-8000-000000000f02", title: "Hamper" }),
    ]);
    expect(screen.getAllByText("Demo")).toHaveLength(1);
    expect(
      screen.getAllByText(
        "Demo draw. The winner is picked the same way, but it runs without a permit.",
      ),
    ).toHaveLength(1);
  });

  it("moves a prize on: confirm details first", async () => {
    vi.mocked(claimPrizeAction).mockResolvedValue({
      ok: true,
      value: prize({ step: "with_business" }),
    });
    const user = userEvent.setup();
    mount([prize({})]);
    expect(screen.getByText(/never sees your real name or email/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Confirm my details: Weekend away" }));
    await waitFor(() =>
      expect(claimPrizeAction).toHaveBeenCalledWith(
        "00000000-0000-4000-8000-000000000f01",
        "confirm_details",
      ),
    );
    expect(refresh).toHaveBeenCalled();
  });

  it("offers 'mark as received' once it is with the business, and nothing once received", () => {
    mount([
      prize({ step: "with_business" }),
      prize({
        holdingId: "00000000-0000-4000-8000-000000000f02",
        title: "Hamper",
        step: "received",
      }),
    ]);
    expect(
      screen.getByRole("button", { name: "Mark as received: Weekend away" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Hamper/ })).not.toBeInTheDocument();
  });

  it("offers no action on a lapsed prize and says it expired", () => {
    mount([prize({ state: "expired", daysLeft: 0 })]);
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
    expect(screen.getByText("Expired")).toBeInTheDocument();
  });

  it("says the last day, and handles a prize with no end date", () => {
    mount([
      prize({ daysLeft: 0 }),
      prize({
        holdingId: "00000000-0000-4000-8000-000000000f03",
        title: "Hamper",
        claimBy: null,
        daysLeft: null,
      }),
    ]);
    expect(screen.getByText(/Last day to claim/)).toBeInTheDocument();
    expect(screen.getByText("No end date")).toBeInTheDocument();
  });

  it("shows a plain failure message when the claim is refused", async () => {
    vi.mocked(claimPrizeAction).mockResolvedValue({ ok: false, code: "failed" });
    const user = userEvent.setup();
    mount([prize({})]);
    await user.click(screen.getByRole("button", { name: /Confirm my details/ }));
    expect(
      await screen.findByText("That didn't go through. Try again in a moment."),
    ).toBeInTheDocument();
  });

  it("reads in Indonesian", () => {
    mount([prize({ daysLeft: 3 })], "id-ID");
    expect(screen.getByRole("list", { name: "Langkah klaim" })).toBeInTheDocument();
    expect(screen.getByText(/Sisa 3 hari untuk klaim/)).toBeInTheDocument();
  });
});
