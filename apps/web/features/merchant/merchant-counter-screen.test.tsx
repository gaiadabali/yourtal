import "@testing-library/jest-dom/vitest";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { buildMerchantDevice } from "./merchant-device";
import { COUNTER_MODES } from "./merchant-counter-modes";
import { MerchantCounterScreen } from "./merchant-counter-screen";
import { getMerchantTranslator } from "./merchant-i18n";

vi.mock("./counter-redemption-actions", () => ({
  counterLookupAction: vi.fn(),
  counterAuthorizeAction: vi.fn(),
  counterCaptureAction: vi.fn(),
  counterLogAction: vi.fn().mockResolvedValue({ ok: true, data: { entries: [] } }),
  counterPickupLookupAction: vi.fn(),
  counterPickupCaptureAction: vi.fn(),
  counterOutletSpendLookupAction: vi.fn(),
  counterOutletSpendCaptureAction: vi.fn(),
}));

const device = buildMerchantDevice({ id: "3f9a2b10-1111-4000-8000-000000000001", region: "AU" });

beforeEach(() => {
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
});

/** The vouchers panel reads today's log on mount; let that settle so no update lands outside act. */
async function mount() {
  const view = render(<MerchantCounterScreen device={device} />);
  await act(async () => {});
  return view;
}

describe("MerchantCounterScreen", () => {
  it("starts on vouchers and switches to reward pickup and back", async () => {
    const user = userEvent.setup();
    await mount();
    const modes = screen.getByRole("radiogroup", { name: "What are you doing?" });
    expect(modes).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Vouchers" })).toBeChecked();

    await user.click(screen.getByRole("radio", { name: "Reward pickup" }));
    expect(screen.getByRole("radio", { name: "Reward pickup" })).toBeChecked();
    await user.click(screen.getByRole("tab", { name: "Enter code" }));
    expect(screen.getByLabelText("Pickup code")).toBeInTheDocument();

    await user.click(screen.getByRole("radio", { name: "Vouchers" }));
    await user.click(screen.getByRole("tab", { name: "Enter code" }));
    expect(screen.getByLabelText("Voucher code")).toBeInTheDocument();
  });

  it("switches to cash spend and asks for the spend code", async () => {
    const user = userEvent.setup();
    await mount();
    await user.click(screen.getByRole("radio", { name: "Cash spend" }));
    expect(screen.getByRole("radio", { name: "Cash spend" })).toBeChecked();
    await user.click(screen.getByRole("tab", { name: "Enter code" }));
    expect(screen.getByLabelText("Spend code")).toBeInTheDocument();
  });

  it("is keyboard operable: arrow keys move between modes", async () => {
    const user = userEvent.setup();
    await mount();
    screen.getByRole("radio", { name: "Vouchers" }).focus();
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("radio", { name: "Reward pickup" })).toBeChecked();
  });

  it("names every mode in both device languages", () => {
    for (const locale of ["en-AU", "id-ID"] as const) {
      const t = getMerchantTranslator(locale);
      for (const mode of COUNTER_MODES) expect(t(`modes.${mode}`).length).toBeGreaterThan(0);
    }
  });
});
