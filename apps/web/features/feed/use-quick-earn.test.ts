import { describe, expect, it, vi } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useQuickEarn } from "./use-quick-earn";
import { startWatchAction } from "./feed-actions";

vi.mock("./feed-actions", () => ({
  startWatchAction: vi.fn(),
  reportWatchProgressAction: vi.fn(),
  completeWatchAction: vi.fn(),
}));

describe("useQuickEarn", () => {
  it("an ordinary server failure still lands on the generic failed phase", async () => {
    vi.mocked(startWatchAction).mockResolvedValue({
      ok: false,
      error: { kind: "network", message: "offline" },
    });
    const { result } = renderHook(() => useQuickEarn("campaign-2"));

    await act(async () => {
      await result.current.start();
    });

    await waitFor(() => expect(result.current.phase.kind).toBe("failed"));
  });
});
