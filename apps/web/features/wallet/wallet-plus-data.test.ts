import { afterEach, describe, expect, it, vi } from "vitest";
import { getPayoutAccountState } from "./wallet-plus-data";

const mocks = vi.hoisted(() => ({ apiFetch: vi.fn() }));
vi.mock("@/lib/api/api-fetch", () => ({ apiFetch: mocks.apiFetch }));

const httpError = (status: number, code: string) => ({
  ok: false,
  error: { kind: "http", status, code, message: code },
});

afterEach(() => mocks.apiFetch.mockReset());

describe("getPayoutAccountState", () => {
  it("returns the view the API gave", async () => {
    mocks.apiFetch.mockResolvedValue({ ok: true, data: { state: "ready", bankLast4: "3456" } });
    expect(await getPayoutAccountState()).toStrictEqual({
      kind: "view",
      view: { state: "ready", bankLast4: "3456" },
    });
    expect(mocks.apiFetch.mock.calls[0]?.[0]).toBe("/api/wallet/cash/payout-account");
  });

  it.each([
    [409, "feature_off"],
    [409, "not_in_region"],
    [403, "forbidden"],
  ])("hides the card for %i %s", async (status, code) => {
    mocks.apiFetch.mockResolvedValue(httpError(status, code));
    expect(await getPayoutAccountState()).toStrictEqual({ kind: "hidden" });
  });

  it("shows the card as unavailable for a provider or network failure", async () => {
    mocks.apiFetch.mockResolvedValue(httpError(502, "provider_failed"));
    expect(await getPayoutAccountState()).toStrictEqual({ kind: "unavailable" });
    mocks.apiFetch.mockResolvedValue({ ok: false, error: { kind: "network", message: "down" } });
    expect(await getPayoutAccountState()).toStrictEqual({ kind: "unavailable" });
  });
});
