import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  HoldingClaimView,
  WalletHoldingHandover,
} from "@yourtal/contracts/reward/holding-handover";
import {
  claimHoldingAction,
  confirmReceivedAction,
  requestPickupCodeAction,
} from "./handover-actions";
import type { HandoverAvatar } from "./handover-avatar";
import { HoldingHandover } from "./holding-handover";
import { HandoversIntl } from "./handovers-test-i18n";

const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./handover-actions", () => ({
  requestPickupCodeAction: vi.fn(),
  claimHoldingAction: vi.fn(),
  confirmReceivedAction: vi.fn(),
}));
// The QR drawing needs a real canvas; what matters here is the payload it is given.
vi.mock("../voucher-qr-code", () => ({
  VoucherQrCode: ({ payload }: { payload: string }) => (
    <div data-testid="qr" data-payload={payload} />
  ),
}));

const request = vi.mocked(requestPickupCodeAction);
const claimAction = vi.mocked(claimHoldingAction);
const received = vi.mocked(confirmReceivedAction);

const HOLDING_ID = "00000000-0000-4000-8000-000000000101";
const ALL: WalletHoldingHandover = { methods: ["counter", "post", "email"], claim: null };

const avatar: HandoverAvatar = {
  name: "Brave Otter",
  email: { value: "brave.otter@spambank.example", simulated: false },
  poBox: { value: "PO Box 4821 Demo", simulated: true },
};

const claimOf = (overrides: Partial<HoldingClaimView> = {}): HoldingClaimView => ({
  holdingId: HOLDING_ID,
  method: "email",
  state: "requested",
  demoAddress: false,
  createdAt: "2026-12-10T01:00:00.000Z",
  sentAt: null,
  receivedAt: null,
  ...overrides,
});

function mount(
  props: {
    handover?: WalletHoldingHandover;
    avatar?: HandoverAvatar | null;
    usable?: boolean;
    locale?: "en-AU" | "id-ID";
  } = {},
) {
  return render(
    <HandoversIntl locale={props.locale ?? "en-AU"}>
      <HoldingHandover
        holdingId={HOLDING_ID}
        title="Free coffee"
        usable={props.usable ?? true}
        handover={props.handover ?? ALL}
        avatar={props.avatar === undefined ? avatar : props.avatar}
      />
    </HandoversIntl>,
  );
}

const inFifteenMinutes = () => new Date(Date.now() + 15 * 60_000).toISOString();

beforeEach(() => {
  refresh.mockReset();
  request.mockReset();
  claimAction.mockReset();
  received.mockReset();
});

describe("HoldingHandover: the ways to get it", () => {
  it("offers exactly the ways the business allows, each named for its item", () => {
    mount({ handover: { methods: ["counter", "email"], claim: null } });
    expect(screen.getByRole("group", { name: "Ways to get Free coffee" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Show at the counter: Free coffee" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Claim by email: Free coffee" })).toBeVisible();
    expect(screen.queryByRole("button", { name: /Claim by post/ })).not.toBeInTheDocument();
  });

  it("offers nothing on an item that is used or has lapsed", () => {
    mount({ usable: false });
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("offers the ways again after a cancelled claim", () => {
    mount({ handover: { ...ALL, claim: claimOf({ state: "cancelled" }) } });
    expect(screen.getByRole("button", { name: /Claim by email/ })).toBeInTheDocument();
    expect(screen.queryByText("Waiting for the business")).not.toBeInTheDocument();
  });

  it("speaks Indonesian for an id-ID member", () => {
    mount({ locale: "id-ID" });
    expect(screen.getByRole("button", { name: "Tunjukkan di kasir: Free coffee" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Klaim lewat pos: Free coffee" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Klaim lewat email: Free coffee" })).toBeVisible();
  });
});

describe("HoldingHandover: show at the counter", () => {
  it("shows the code big, says it expires in 15 minutes and is shown once", async () => {
    request.mockResolvedValue({
      ok: true,
      value: {
        holdingId: HOLDING_ID,
        title: "Free coffee",
        code: "K7M2Q9XT4P",
        expiresAt: inFifteenMinutes(),
      },
    });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Show at the counter/ }));

    const dialog = await screen.findByRole("dialog", { name: "Show this at the counter" });
    expect(request).toHaveBeenCalledWith(HOLDING_ID);
    expect(await within(dialog).findByTestId("pickup-code")).toHaveTextContent("K7M2Q9XT4P");
    expect(within(dialog).getByText(/Works for 15 minutes\. Expires at/)).toBeInTheDocument();
    expect(within(dialog).getByText(/left$/)).toBeInTheDocument();
    expect(within(dialog).getByText(/shown once/)).toBeInTheDocument();
    expect(within(dialog).getByTestId("qr")).toHaveAttribute("data-payload", "K7M2Q9XT4P");
    expect(
      within(dialog).queryByRole("button", { name: "Get a new code" }),
    ).not.toBeInTheDocument();
  });

  it("marks a code past its time as expired and asks for a new one on request", async () => {
    request
      .mockResolvedValueOnce({
        ok: true,
        value: {
          holdingId: HOLDING_ID,
          title: "Free coffee",
          code: "OLDCODE123",
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        },
      })
      .mockResolvedValueOnce({
        ok: true,
        value: {
          holdingId: HOLDING_ID,
          title: "Free coffee",
          code: "NEWCODE456",
          expiresAt: inFifteenMinutes(),
        },
      });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Show at the counter/ }));
    expect(await screen.findByText("This code has expired.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Get a new code" }));
    expect(await screen.findByText("NEWCODE456")).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
  });

  it.each([
    ["feature_off", "Claiming isn't switched on yet."],
    ["not_found", "We couldn't find this item. It may already be used or have expired."],
    ["something_else", "Something went wrong. Please try again."],
  ])("says what %s means", async (code, message) => {
    request.mockResolvedValue({ ok: false, code });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Show at the counter/ }));
    expect(await screen.findByText(message)).toBeInTheDocument();
  });

  it("forgets the code once the sheet is closed", async () => {
    request.mockResolvedValue({
      ok: true,
      value: {
        holdingId: HOLDING_ID,
        title: "Free coffee",
        code: "K7M2Q9XT4P",
        expiresAt: inFifteenMinutes(),
      },
    });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Show at the counter/ }));
    await screen.findByText("K7M2Q9XT4P");
    await user.click(
      within(screen.getByRole("dialog")).getAllByRole("button", { name: "Close" })[0]!,
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("K7M2Q9XT4P")).not.toBeInTheDocument();
  });
});

describe("HoldingHandover: claim by email or post", () => {
  it("shows exactly what the business receives, then claims and says it is waiting", async () => {
    claimAction.mockResolvedValue({ ok: true, value: claimOf() });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Claim by email/ }));

    const dialog = await screen.findByRole("dialog", { name: "Claim Free coffee by email" });
    expect(within(dialog).getByTestId("claim-avatar-name")).toHaveTextContent("Brave Otter");
    expect(within(dialog).getByText("brave.otter@spambank.example")).toBeInTheDocument();
    expect(within(dialog).queryByText("Demo")).not.toBeInTheDocument();
    expect(within(dialog).queryByText(/PO Box/)).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Send my claim" }));
    expect(claimAction).toHaveBeenCalledWith(HOLDING_ID, "email");
    expect(await screen.findByText("Waiting for the business")).toBeInTheDocument();
    expect(screen.getByText("Claimed by email")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Claim by/ })).not.toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("marks a demo P.O. Box with the Demo badge and the plain parcel line", async () => {
    claimAction.mockResolvedValue({
      ok: true,
      value: claimOf({ method: "post", demoAddress: true }),
    });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Claim by post/ }));

    const dialog = await screen.findByRole("dialog", { name: "Claim Free coffee by post" });
    expect(within(dialog).getByText("PO Box 4821 Demo")).toBeInTheDocument();
    expect(within(dialog).getByText("Demo")).toBeInTheDocument();
    expect(within(dialog).getByText("Demo parcel. Nothing was posted.")).toBeInTheDocument();

    await user.click(within(dialog).getByRole("button", { name: "Send my claim" }));
    expect(claimAction).toHaveBeenCalledWith(HOLDING_ID, "post");
    expect(await screen.findByText("Claimed by post")).toBeInTheDocument();
    expect(screen.getByText("Demo parcel. Nothing was posted.")).toBeInTheDocument();
  });

  it("does not call a real P.O. Box a demo one", async () => {
    const user = userEvent.setup();
    mount({ avatar: { ...avatar, poBox: { value: "PO Box 12 Sydney", simulated: false } } });
    await user.click(screen.getByRole("button", { name: /Claim by post/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText("PO Box 12 Sydney")).toBeInTheDocument();
    expect(within(dialog).queryByText(/Demo/)).not.toBeInTheDocument();
  });

  it("will not claim by email until the avatar has an address, and says where to set it up", async () => {
    const user = userEvent.setup();
    mount({ avatar: { ...avatar, email: null } });
    await user.click(screen.getByRole("button", { name: /Claim by email/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/doesn't have an email address yet/)).toBeInTheDocument();
    expect(
      within(dialog).getByRole("link", { name: "Set up your avatar's email" }),
    ).toHaveAttribute("href", "/mail");
    expect(within(dialog).getByRole("button", { name: "Send my claim" })).toBeDisabled();
  });

  it("will not claim by post until the avatar has a P.O. Box", async () => {
    const user = userEvent.setup();
    mount({ avatar: { ...avatar, poBox: null } });
    await user.click(screen.getByRole("button", { name: /Claim by post/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/doesn't have a P\.O\. Box yet/)).toBeInTheDocument();
    expect(within(dialog).getByRole("link", { name: "Open your avatar" })).toHaveAttribute(
      "href",
      "/me",
    );
    expect(within(dialog).getByRole("button", { name: "Send my claim" })).toBeDisabled();
  });

  it("says so when the avatar could not be read, and does not claim", async () => {
    const user = userEvent.setup();
    mount({ avatar: null });
    await user.click(screen.getByRole("button", { name: /Claim by email/ }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/couldn't load your avatar's details/)).toBeInTheDocument();
    expect(within(dialog).getByRole("button", { name: "Send my claim" })).toBeDisabled();
    expect(claimAction).not.toHaveBeenCalled();
  });

  it.each([
    ["avatar_email_needed", "Your avatar needs an email address before you can claim by email."],
    ["method_not_allowed", "The business doesn't offer that way to receive this."],
    ["feature_off", "Claiming isn't switched on yet."],
  ])("keeps the sheet open and explains %s", async (code, message) => {
    claimAction.mockResolvedValue({ ok: false, code });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Claim by email/ }));
    await user.click(await screen.findByRole("button", { name: "Send my claim" }));
    expect(await within(screen.getByRole("dialog")).findByText(message)).toBeInTheDocument();
  });

  it("refreshes when the item was already claimed elsewhere", async () => {
    claimAction.mockResolvedValue({ ok: false, code: "already_claimed" });
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByRole("button", { name: /Claim by email/ }));
    await user.click(await screen.findByRole("button", { name: "Send my claim" }));
    expect(await screen.findByText("This has already been claimed.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });
});

describe("HoldingHandover: after the claim", () => {
  it("shows Waiting for the business, with the demo parcel line for a demo address", () => {
    mount({
      handover: { ...ALL, claim: claimOf({ method: "post", demoAddress: true }) },
    });
    expect(screen.getByText("Waiting for the business")).toBeInTheDocument();
    expect(screen.getByText("Demo parcel. Nothing was posted.")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("shows On its way with an I got it button that confirms receipt", async () => {
    received.mockResolvedValue({
      ok: true,
      value: claimOf({ state: "received", receivedAt: "2026-12-12T01:00:00.000Z" }),
    });
    const user = userEvent.setup();
    mount({
      handover: { ...ALL, claim: claimOf({ state: "sent", sentAt: "2026-12-11T01:00:00.000Z" }) },
    });
    expect(screen.getByText("On its way")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "I got it: Free coffee" }));
    expect(received).toHaveBeenCalledWith(HOLDING_ID);
    expect(await screen.findByText("Received")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /I got it/ })).not.toBeInTheDocument();
  });

  it("shows Received and nothing more once it is done", () => {
    mount({
      handover: {
        ...ALL,
        claim: claimOf({
          state: "received",
          sentAt: "2026-12-11T01:00:00.000Z",
          receivedAt: "2026-12-12T01:00:00.000Z",
        }),
      },
    });
    expect(screen.getByText("Received")).toBeInTheDocument();
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  });

  it("says so when confirming receipt fails, and leaves the button", async () => {
    received.mockResolvedValue({ ok: false, code: "failed" });
    const user = userEvent.setup();
    mount({ handover: { ...ALL, claim: claimOf({ state: "sent" }) } });
    await user.click(screen.getByRole("button", { name: /I got it/ }));
    expect(await screen.findByText("Something went wrong. Please try again.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /I got it/ })).toBeInTheDocument();
  });

  it("reads the states in Indonesian", () => {
    mount({ locale: "id-ID", handover: { ...ALL, claim: claimOf({ state: "sent" }) } });
    expect(screen.getByText("Sedang dikirim")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sudah kuterima: Free coffee" })).toBeInTheDocument();
  });
});
