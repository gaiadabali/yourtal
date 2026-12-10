import "@testing-library/jest-dom/vitest";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CounterOutletSpendResult } from "@yourtal/contracts/reward/partner-outlet";
import { toMinorUnits } from "@yourtal/contracts/money";
import { buildMerchantDevice } from "./merchant-device";
import { MerchantOutletSpendPanel } from "./merchant-outlet-spend-panel";
import type { OutletSpendLogEntry } from "./merchant-outlet-spend-state";

type AsyncMock = (...args: unknown[]) => Promise<unknown>;
const lookup = vi.fn<AsyncMock>();
const capture = vi.fn<AsyncMock>();

vi.mock("./counter-redemption-actions", () => ({
  counterOutletSpendLookupAction: (...args: unknown[]) => lookup(...args),
  counterOutletSpendCaptureAction: (...args: unknown[]) => capture(...args),
}));

const device = buildMerchantDevice({ id: "3f9a2b10-1111-4000-8000-000000000001", region: "AU" });
const idDevice = buildMerchantDevice({ id: "3f9a2b10-1111-4000-8000-000000000001", region: "ID" });

const found: CounterOutletSpendResult = {
  spendId: "00000000-0000-4000-8000-000000000b01",
  outletName: "Harbour Cafe",
  state: "issued",
  funding: {
    currency: "AUD",
    memberCashMinor: toMinorUnits(1000),
    businessUpliftMinor: toMinorUnits(600),
    counterValueMinor: toMinorUnits(1600),
  },
};

const refusal = (code: string, status: number) => ({
  ok: false,
  error: { kind: "http", status, code, message: code },
});

/** Holds the log the way the counter screen does, so a captured spend shows in Today's log. */
function Harness({ locale = device }: { locale?: typeof device }) {
  const [log, setLog] = useState<OutletSpendLogEntry[]>([]);
  return (
    <MerchantOutletSpendPanel
      device={locale}
      spendLog={log}
      onSpendCaptured={(entry) => setLog((rows) => [...rows, entry])}
    />
  );
}

type User = ReturnType<typeof userEvent.setup>;

async function typeCode(
  user: User,
  { tab = "Enter code", label = "Spend code", button = "Look up spend" } = {},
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

describe("MerchantOutletSpendPanel", () => {
  it("asks for the spend code in the spend wording, not the voucher's", () => {
    render(<Harness />);
    expect(screen.getByRole("tab", { name: "Enter code" })).toBeInTheDocument();
    expect(screen.queryByText("Look up voucher")).not.toBeInTheDocument();
  });

  it("shows the member's cash, the uplift and the total in AUD, and nothing about the member", async () => {
    lookup.mockResolvedValue({
      ok: true,
      data: { ...found, memberName: "Real Person", avatarEmail: "x@spambank.example" },
    });
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);

    const panel = await screen.findByRole("region", { name: "Take this off the bill?" });
    expect(lookup).toHaveBeenCalledWith("K7M2Q9XT4P");
    const line = (label: string) => within(panel).getByText(label).nextElementSibling;
    expect(line("Member's cash")).toHaveTextContent("AUD $10.00");
    expect(line("Uplift from the business")).toHaveTextContent("AUD $6.00");
    expect(line("Take off the bill")).toHaveTextContent("AUD $16.00");
    expect(within(panel).getByText("Harbour Cafe")).toBeInTheDocument();
    expect(panel.textContent).not.toMatch(/Real Person|spambank/i);
    expect(screen.queryByText("Spend recorded")).not.toBeInTheDocument();
  });

  it("captures once, lists it in Today's log, and a second capture says Already used", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    capture
      .mockResolvedValueOnce({ ok: true, data: { ...found, state: "captured" } })
      .mockResolvedValueOnce(refusal("spend_not_open", 409));
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm spend" }));

    expect(await screen.findByText("Spend recorded")).toBeInTheDocument();
    expect(screen.getByText("Take AUD $16.00 off the bill.")).toBeInTheDocument();
    expect(capture).toHaveBeenCalledWith(
      expect.objectContaining({ code: "K7M2Q9XT4P", idempotencyKey: expect.any(String) }),
    );
    const log = screen.getByRole("heading", { name: "Today's redemptions" }).closest("div");
    expect(log?.parentElement).toHaveTextContent("Harbour Cafe");
    expect(log?.parentElement).toHaveTextContent("Cash spend");
    expect(log?.parentElement).toHaveTextContent("AUD $16.00");

    await user.click(screen.getByRole("button", { name: "Record another spend" }));
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm spend" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Already used");
    expect(screen.queryByText("Spend recorded")).not.toBeInTheDocument();
  });

  it("treats a spend that is already captured at lookup as used, without offering to take it off", async () => {
    lookup.mockResolvedValue({ ok: true, data: { ...found, state: "captured" } });
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent("Already used");
    expect(screen.queryByRole("button", { name: "Confirm spend" })).not.toBeInTheDocument();
  });

  it.each([
    ["spend_not_found", 404, "Code not found"],
    ["spend_expired", 410, "Code expired"],
    ["spend_not_open", 409, "Already used"],
    ["insufficient_cash", 409, "Not enough cash"],
  ])("says plainly what %s means at lookup", async (code, status, heading) => {
    lookup.mockResolvedValue(refusal(code, status));
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    expect(await screen.findByRole("alert")).toHaveTextContent(heading);
    expect(capture).not.toHaveBeenCalled();
  });

  it("gives an expired code its own message when the capture is refused, and logs nothing", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    capture.mockResolvedValue(refusal("spend_expired", 410));
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm spend" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Code expired");
    expect(screen.queryByText("Spend recorded")).not.toBeInTheDocument();
    expect(screen.getByText("No redemptions yet today.")).toBeInTheDocument();
  });

  it("retries a dropped capture with the same idempotency key", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    capture
      .mockResolvedValueOnce({ ok: false, error: { kind: "network", message: "down" } })
      .mockResolvedValueOnce({ ok: true, data: { ...found, state: "captured" } });
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    await user.click(await screen.findByRole("button", { name: "Confirm spend" }));
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Spend recorded")).toBeInTheDocument();
    const [first, second] = capture.mock.calls.map(([args]) => args as { idempotencyKey: string });
    expect(first?.idempotencyKey).toBe(second?.idempotencyKey);
  });

  it("is refused offline, with the connectivity banner, and never calls the capture", async () => {
    lookup.mockResolvedValue({ ok: true, data: found });
    const user = userEvent.setup();
    render(<Harness />);
    await typeCode(user);
    const confirm = await screen.findByRole("button", { name: "Confirm spend" });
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
    render(<Harness locale={idDevice} />);
    await typeCode(user, {
      tab: "Masukkan kode",
      label: "Kode belanja",
      button: "Cari belanja",
    });
    expect(await screen.findByRole("region", { name: "Potong dari tagihan?" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Konfirmasi belanja" })).toBeInTheDocument();
  });

  it("does not look up an empty code", async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole("tab", { name: "Enter code" }));
    expect(screen.getByRole("button", { name: "Look up spend" })).toBeDisabled();
    await waitFor(() => expect(lookup).not.toHaveBeenCalled());
  });
});
