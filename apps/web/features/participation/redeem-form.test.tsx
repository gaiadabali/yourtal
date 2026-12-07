import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import enParticipation from "@/messages/en-AU/participation.json";
import { RedeemForm, formatTypedCode } from "./redeem-form";
import type { RedeemOutcome } from "./redeem-actions";

const CAMPAIGN = "11111111-1111-4111-8111-111111111111";
const GOOD: Extract<RedeemOutcome, { ok: true }> = {
  ok: true,
  result: {
    redemptionId: "22222222-2222-4222-8222-222222222222",
    campaignId: CAMPAIGN,
    channel: "print_code",
    state: "verified",
    sessionId: "33333333-3333-4333-8333-333333333333",
  },
};

function renderForm(redeem: (code: string, key: string) => Promise<RedeemOutcome>) {
  render(
    <NextIntlClientProvider locale="en-AU" messages={{ participation: enParticipation }}>
      <RedeemForm redeem={redeem} />
    </NextIntlClientProvider>,
  );
}

describe("formatTypedCode", () => {
  it("shows XXXXX-XXXXX whether or not the dash was typed, upper-cased, and stops at ten", () => {
    expect(formatTypedCode("abcde23456")).toBe("ABCDE-23456");
    expect(formatTypedCode("abcde-23456")).toBe("ABCDE-23456");
    expect(formatTypedCode(" abc de ")).toBe("ABCDE");
    expect(formatTypedCode("abcde234567890")).toBe("ABCDE-23456");
  });
});

describe("RedeemForm", () => {
  it("formats as you type and sends the code with an idempotency key", async () => {
    const user = userEvent.setup();
    const redeem = vi.fn().mockResolvedValue(GOOD);
    renderForm(redeem);
    const input = screen.getByLabelText("Your code");
    await user.type(input, "abcde23456");
    expect(input).toHaveValue("ABCDE-23456");
    await user.click(screen.getByRole("button", { name: "Check code" }));
    expect(redeem).toHaveBeenCalledWith("ABCDE-23456", expect.any(String));
  });

  it("refuses a malformed code before asking the server", async () => {
    const user = userEvent.setup();
    const redeem = vi.fn();
    renderForm(redeem);
    await user.type(screen.getByLabelText("Your code"), "ABC");
    await user.click(screen.getByRole("button", { name: "Check code" }));
    expect(redeem).not.toHaveBeenCalled();
    expect(await screen.findByRole("alert")).toHaveTextContent("A code has 10 letters and numbers");
  });

  it.each([
    ["invalid_code", "We can't find that code"],
    ["code_used", "That code has already been used."],
    ["already_redeemed", "You've already taken part with this code."],
    ["campaign_not_running", "This campaign isn't running right now."],
    ["wrong_region", "That code isn't available in your region."],
    ["not_for_teens", "This campaign isn't available on teen accounts."],
    ["signed_out", "Sign in again to enter a code."],
    ["generic", "That didn't work. Try again in a moment."],
  ] as const)("words the %s refusal", async (reason, text) => {
    const user = userEvent.setup();
    renderForm(vi.fn().mockResolvedValue({ ok: false, reason }));
    await user.type(screen.getByLabelText("Your code"), "ABCDE23456");
    await user.click(screen.getByRole("button", { name: "Check code" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
  });

  it("on success names the channel and leads to the quiz on the campaign's watch page", async () => {
    const user = userEvent.setup();
    renderForm(vi.fn().mockResolvedValue(GOOD));
    await user.type(screen.getByLabelText("Your code"), "ABCDE23456");
    await user.click(screen.getByRole("button", { name: "Check code" }));
    expect(await screen.findByText("Code accepted")).toBeVisible();
    expect(screen.getByText(/You took part through Print code\./)).toBeVisible();
    expect(screen.getByRole("link", { name: "Take the quiz" })).toHaveAttribute(
      "href",
      `/watch/${CAMPAIGN}`,
    );
    await user.click(screen.getByRole("button", { name: "Enter another code" }));
    expect(screen.getByLabelText("Your code")).toHaveValue("");
  });

  it("has no quiz button for an entry that is already completed", async () => {
    const user = userEvent.setup();
    renderForm(
      vi.fn().mockResolvedValue({ ok: true, result: { ...GOOD.result, state: "completed" } }),
    );
    await user.type(screen.getByLabelText("Your code"), "ABCDE23456");
    await user.click(screen.getByRole("button", { name: "Check code" }));
    expect(await screen.findByText(/already finished this one/)).toBeVisible();
    expect(screen.queryByRole("link", { name: "Take the quiz" })).toBeNull();
  });
});
