import "@testing-library/jest-dom/vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import { beforeEach, describe, expect, it, vi } from "vitest";
import enStaff from "@/messages/en-AU/staff.json";
import idStaff from "@/messages/id-ID/staff.json";
import { SpambankBlockActions } from "./spambank-block-actions";
import { decideBlockAction } from "./spambank-blocks-actions";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./spambank-blocks-actions", () => ({ decideBlockAction: vi.fn() }));

function intl(locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      messages={{ staff: locale === "en-AU" ? enStaff : idStaff }}
    >
      <SpambankBlockActions domain="loudnews.example" />
    </NextIntlClientProvider>,
  );
}

beforeEach(() => {
  vi.mocked(decideBlockAction).mockReset();
  refresh.mockReset();
});

describe("group block decisions", () => {
  it("lifts a block with a recorded reason, then re-reads the page", async () => {
    const user = userEvent.setup();
    vi.mocked(decideBlockAction).mockResolvedValue({ ok: true });
    intl();
    await user.click(screen.getByRole("button", { name: "Lift block on loudnews.example" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "Appeal shows consent was recorded");
    await user.click(within(dialog).getByRole("button", { name: "Lift block" }));
    expect(decideBlockAction).toHaveBeenCalledWith(
      "loudnews.example",
      "lift",
      "Appeal shows consent was recorded",
    );
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("upholds a block, and keeps the reason when the call fails", async () => {
    const user = userEvent.setup();
    vi.mocked(decideBlockAction).mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "offline" },
    });
    intl();
    await user.click(screen.getByRole("button", { name: "Uphold block on loudnews.example" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText(/Reason/), "No consent shown");
    await user.click(within(dialog).getByRole("button", { name: "Uphold block" }));
    expect(decideBlockAction).toHaveBeenCalledWith(
      "loudnews.example",
      "uphold",
      "No consent shown",
    );
    expect(
      await screen.findByText("That action could not be completed. Try again."),
    ).toBeInTheDocument();
    expect(refresh).not.toHaveBeenCalled();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    intl("id-ID");
    expect(
      screen.getByRole("button", { name: "Cabut blokir untuk loudnews.example" }),
    ).toBeInTheDocument();
  });
});
