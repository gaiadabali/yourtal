import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { CodeBatch } from "@yourtal/contracts/profile/api";
import enParticipation from "@/messages/en-AU/participation.json";
import { ParticipationCodesPanel } from "./participation-codes-panel";
import type { ParticipationCodesActions } from "./participation-codes-panel";

const BATCH: CodeBatch = {
  id: "44444444-4444-4444-8444-444444444444",
  channel: "print_code",
  kind: "one_use",
  count: 500,
  label: "Weekend insert",
  createdAt: "2026-12-07T00:00:00.000Z",
  exported: false,
  redemptions: { verified: 12, completed: 7, voided: 1 },
};

function actions(overrides: Partial<ParticipationCodesActions> = {}): ParticipationCodesActions {
  return {
    list: vi.fn().mockResolvedValue({ ok: true, data: { batches: [BATCH] } }),
    create: vi.fn().mockResolvedValue({ ok: true, data: { ...BATCH, id: "b2", label: "New" } }),
    exportBatch: vi
      .fn()
      .mockResolvedValue({ ok: true, csv: "code,channel\nA,print_code\n", filename: "codes.csv" }),
    ...overrides,
  };
}

function renderPanel(a: ParticipationCodesActions, readOnly = false) {
  render(
    <NextIntlClientProvider locale="en-AU" messages={{ participation: enParticipation }}>
      <ParticipationCodesPanel defaultChannel="print_code" readOnly={readOnly} actions={a} />
    </NextIntlClientProvider>,
  );
}

const createUrl = vi.fn(() => "blob:test");

beforeEach(() => {
  createUrl.mockClear();
  URL.createObjectURL = createUrl;
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => undefined);
});
afterEach(() => vi.restoreAllMocks());

describe("ParticipationCodesPanel", () => {
  it("lists batches with how many were entered, completed and voided", async () => {
    renderPanel(actions());
    const list = await screen.findByRole("list", { name: "Code batches for this campaign" });
    expect(list).toHaveTextContent("Weekend insert");
    expect(list).toHaveTextContent("Print code");
    expect(list).toHaveTextContent("One use per code");
    for (const n of ["500", "12", "7", "1"]) expect(list).toHaveTextContent(n);
  });

  it("makes a batch with the chosen channel, kind, count and label", async () => {
    const user = userEvent.setup();
    const a = actions();
    renderPanel(a);
    await screen.findByText("Weekend insert");
    await user.selectOptions(screen.getByLabelText("Channel"), "direct_mail");
    const count = screen.getByLabelText("How many codes");
    await user.clear(count);
    await user.type(count, "250");
    await user.type(screen.getByLabelText("Label (optional)"), "Letters");
    await user.click(screen.getByRole("button", { name: "Make codes" }));
    expect(a.create).toHaveBeenCalledWith(
      { channel: "direct_mail", kind: "one_use", count: 250, label: "Letters" },
      expect.any(String),
    );
    expect(await screen.findByText("Batch made. Export it to get the codes.")).toBeVisible();
    expect(await screen.findByText("New")).toBeVisible();
  });

  it("asks TV or radio only for a broadcast batch, and sends the choice", async () => {
    const user = userEvent.setup();
    const a = actions();
    renderPanel(a);
    await screen.findByText("Weekend insert");
    expect(screen.queryByLabelText("Said on")).toBeNull();
    await user.selectOptions(screen.getByLabelText("Channel"), "broadcast_response");
    await user.selectOptions(screen.getByLabelText("Said on"), "radio");
    await user.click(screen.getByRole("button", { name: "Make codes" }));
    expect(a.create).toHaveBeenCalledWith(
      expect.objectContaining({ channel: "broadcast_response", medium: "radio" }),
      expect.any(String),
    );
    // Switching away drops it again.
    await user.selectOptions(screen.getByLabelText("Channel"), "print_code");
    await user.click(screen.getByRole("button", { name: "Make codes" }));
    expect(a.create).toHaveBeenLastCalledWith(
      expect.not.objectContaining({ medium: expect.anything() }),
      expect.any(String),
    );
  });

  it("shows a batch's medium beside its channel", async () => {
    renderPanel(
      actions({
        list: vi.fn().mockResolvedValue({
          ok: true,
          data: { batches: [{ ...BATCH, channel: "broadcast_response", medium: "tv" }] },
        }),
      }),
    );
    const list = await screen.findByRole("list", { name: "Code batches for this campaign" });
    expect(list).toHaveTextContent("TV or radio");
    expect(list).toHaveTextContent("TV");
  });

  it("makes a shared code as a single code and locks the count", async () => {
    const user = userEvent.setup();
    const a = actions();
    renderPanel(a);
    await screen.findByText("Weekend insert");
    await user.selectOptions(screen.getByLabelText("Code type"), "per_member");
    expect(screen.getByLabelText("How many codes")).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Make codes" }));
    expect(a.create).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "per_member", count: 1 }),
      expect.any(String),
    );
  });

  it("refuses a count outside 1 to 5,000 without calling the API", async () => {
    const user = userEvent.setup();
    const a = actions();
    renderPanel(a);
    await screen.findByText("Weekend insert");
    const count = screen.getByLabelText("How many codes");
    await user.clear(count);
    await user.type(count, "9000");
    expect(screen.getByText("Enter a whole number from 1 to 5,000.")).toBeVisible();
    expect(screen.getByRole("button", { name: "Make codes" })).toBeDisabled();
  });

  it("warns that an export works once, then downloads it and marks the batch exported", async () => {
    const user = userEvent.setup();
    const a = actions();
    renderPanel(a);
    await user.click(await screen.findByRole("button", { name: "Export CSV for Weekend insert" }));
    expect(screen.getByText(/can be downloaded once/)).toBeVisible();
    expect(a.exportBatch).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Download now" }));
    expect(a.exportBatch).toHaveBeenCalledWith(BATCH.id);
    expect(createUrl).toHaveBeenCalled();
    expect(await screen.findByText("Exported")).toBeVisible();
    expect(screen.queryByRole("button", { name: /Export CSV/ })).toBeNull();
  });

  it("says so when the batch was already exported", async () => {
    const user = userEvent.setup();
    renderPanel(
      actions({ exportBatch: vi.fn().mockResolvedValue({ ok: false, code: "already_exported" }) }),
    );
    await user.click(await screen.findByRole("button", { name: /Export CSV/ }));
    await user.click(screen.getByRole("button", { name: "Download now" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This batch was already exported.");
    expect(createUrl).not.toHaveBeenCalled();
  });

  it("read-only: lists batches but offers neither the form nor an export", async () => {
    renderPanel(actions(), true);
    await screen.findByText("Weekend insert");
    expect(screen.queryByRole("button", { name: "Make codes" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Export CSV/ })).toBeNull();
  });
});
