"use client";

import { useCallback, useState } from "react";
import { handoverErrorKey, type HandoverErrorKey } from "./handover-avatar";
import { requestPickupCodeAction } from "./handover-actions";

export type PickupView =
  | { readonly kind: "loading" }
  | { readonly kind: "ready"; readonly code: string; readonly expiresAt: string }
  | { readonly kind: "error"; readonly key: HandoverErrorKey };

/**
 * Asks for a pickup code only when told to (a tap), never from an effect: a code is shown once,
 * so a double-run effect would burn one. The code lives in this state and nowhere else.
 */
export function usePickupCode(holdingId: string) {
  const [view, setView] = useState<PickupView>({ kind: "loading" });

  const request = useCallback(async () => {
    setView({ kind: "loading" });
    const result = await requestPickupCodeAction(holdingId);
    setView(
      result.ok
        ? { kind: "ready", code: result.value.code, expiresAt: result.value.expiresAt }
        : { kind: "error", key: handoverErrorKey(result.code) },
    );
  }, [holdingId]);

  /** Forgets the code when the sheet closes, so it is never on screen twice. */
  const clear = useCallback(() => setView({ kind: "loading" }), []);

  return { view, request, clear };
}
