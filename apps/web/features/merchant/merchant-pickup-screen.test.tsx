import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CounterPickupResult } from "@yourtal/contracts/reward/holding-handover";
import { buildMerchantDevice } from "./merchant-device";
import { MerchantPickupScreen } from "./merchant-pickup-screen";

type AsyncMock = (...args: unknown[]) => Promise<unknown>;
const lookup = vi.fn<AsyncMock>();
const capture = vi.fn<AsyncMock>();

vi.mock("./counter-redemption-actions", () => ({
  counterPickupLookupAction: (...args: unknown[]) => lookup(...args),
  counterPickupCaptureAction: (...args: unknown[]) => capture(...args),
}));

const device = buildMerchantDevice({ id: "3f9a2b10-1111-4000-8000-000000000001", region: "AU" });
const idDevice = buildMerchantDevice({ id: "3f9a2b10-1111-4000-8000-000000000001", region: "ID" });

const found: CounterPickupResult = {
  pickupId: "00000000-0000-4000-8000-000000000a01",
  itemTitle: "Free coffee",
  itemKind: "freebie",
  quantity: 2,
  avatarName: "Brave Otter",
  state: "issued",
};

const refusal = (code: string, status: number) => ({
  ok: false,
  error: { kind: "http", status, code, message: code },
});

type User = ReturnType<typeof userEvent.setup>;

async function typeCode(
  user: User,
  { tab = "Enter code", label = "Pickup code", button = "Look up pickup" } = {},
) {
  await user.click(screen.getByRole("tab", { name: tab }));
  await user.type(screen.getByLabelText(label), "K7M2Q9XT4P");
  await user.click(screen.getByRole("button", { name: button }));
}

beforeEach(() => {
  Object.defineProperty(navigator, "onLine", { value: true, configurable: true });
  lookup.mockReset();
  capture.mockReset();
});

describe("MerchantPickupScreen", () => {
  it("asks for the pickup code in the pickup wording, not the voucher's", () => {
    render(<MerchantPickupScreen device={device} />);
    expect(screen.getByRole("tab", { name: "Enter code" })).toBeInTheDocument();
    expect(screen.queryByText("Look up voucher")).not.toBeInTheDocument();
  });

  it("shows only the item, the quantity and the avatar's name, then hands it over on confirm", async () => {
    // The API sends no more than this; extra fields on the object must still never reach the screen.
    lookup.mockResolvedValue({
      ok: true,
      data: { ...found, memberName: "Real Person", avatarEmail: "x@spambank.example" },
    });
    capture.mockResolvedValue({ ok: true, data: { ...found, state: "captured" } });
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);

    const panel = await screen.findByRole("region", { name: "Hand this over?" });
    expect(lookup).toHaveBeenCalledWith("K7M2Q9XT4P");
    expect(within(panel).getByText("Free coffee")).toBeInTheDocument();
    expect(within(panel).getByText("2")).toBeInTheDocument();
    expect(within(panel).getByText("Brave Otter")).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/Real Person|spambank|freebie/i);
    expect(screen.queryByText("Handed over")).not.toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Confirm handover" }));
    expect(await screen.findByText("Handed over")).toBeInTheDocument();
    expect(screen.getByText("Free coffee × 2")).toBeInTheDocument();
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ code: "K7M2Q9XT4P", idempotencyKey: expect.any(String) }),
    );

    await user.click(screen.getByRole("button", { name: "Hand over another" }));
    expect(screen.getByRole("tab", { name: "Enter code" })).toBeInTheDocument();
  });

  it.each([
    ["pickup_not_found", 404, "Code not found"],
    ["pickup_expired", 410, "Code expired"],
    ["pickup_not_open", 409, "Already handed over"],
    ["feature_off", 409, "Reward pickup isn't switched on"],
  ])("says plainly what %s means at lookup", async (code, status, heading) => {
    lookup.mockResolvedValue(refusal(code, status));
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(heading);
    expect(capture).not.toHaveBeenCalled();
  });

  it("treats a pickup that is already captured as used, without offering to hand it over", async () => {
    lookup.mockResolvedValue({ ok: true, data: { ...found, state: "captured" } });
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already handed over");
    expect(screen.queryByRole("button", { name: "Confirm handover" })).not.toBeInTheDocument();
  });

  it("refuses the capture when it is refused, and shows nothing as handed over", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    capture.mockResolvedValue(refusal("pickup_expired", 410));
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm handover" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Code expired");
    expect(screen.queryByText("Handed over")).not.toBeInTheDocument();
  });

  it("retries a dropped capture with the same idempotency key", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    capture
      .mockResolvedValueOnce({ ok: false, error: { kind: "network", message: "down" } })
      .mockResolvedValueOnce({ ok: true, data: { ...found, state: "captured" } });
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm handover" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Handed over")).toBeInTheDocument();
    const [first, second] = capture.mock.calls.map(([args]) => args as { idempotencyKey: string });
    expect(first?.idempotencyKey).toBe(second?.idempotencyKey);
  });

  it("is refused offline, with the connectivity banner, and never calls the capture", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await typeCode(user);
    const confirm = await screen.findByRole("button", { name: "Confirm handover" });
    Object.defineProperty(navigator, "onLine", { value: false, configurable: true });
    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(await screen.findByText("Offline")).toBeInTheDocument();
    await user.click(confirm);
    expect(await screen.findByText("Can't redeem offline")).toBeInTheDocument();
    expect(capture).not.toHaveBeenCalled();
  });

  it("speaks the device's own language", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={idDevice} />);
    await typeCode(user, {
      tab: "Masukkan kode",
      label: "Kode pengambilan",
      button: "Cari pengambilan",
    });
    expect(await screen.findByRole("region", { name: "Serahkan sekarang?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Konfirmasi penyerahan" })).toBeInTheDocument();
  });

  it("does not look up an empty code", async () => {
    const user = userEvent.setup();
    render(<MerchantPickupScreen device={device} />);
    await user.click(screen.getByRole("tab", { name: "Enter code" }));
    expect(screen.getByRole("button", { name: "Look up pickup" })).toBeDisabled();
    await waitFor(() => expect(lookup).not.toHaveBeenCalled());
  });
});
