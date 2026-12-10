import type { CounterPickupResult } from "@yourtal/contracts/reward/holding-handover";
import type { ApiError } from "@/lib/api/api-fetch";

/** Why a pickup could not be handed over, as the counter words it. */
export type PickupFailure =
  "not_found" | "expired" | "already_used" | "feature_off" | "network" | "offline";

/** The handover being confirmed: the code that was typed, what it is for, and the capture's own key. */
export interface PickupDraft {
  code: string;
  result: CounterPickupResult;
  /** Minted once per lookup and reused on a retry, so a retried confirm never hands over twice. */
  captureKey: string;
}

/** One screen per step; no step shows "handed over" before the capture has answered. */
export type MerchantPickupStep =
  | { step: "identify" }
  | { step: "looking_up" }
  | ({ step: "found" } & PickupDraft)
  | ({ step: "processing" } & PickupDraft)
  | { step: "done"; result: CounterPickupResult }
  /** `draft` is kept only where a retry of the same capture makes sense (a dropped connection). */
  | { step: "failed"; failure: PickupFailure; draft: PickupDraft | null };

/** The API's own codes (`counter-pickup.controller.ts`), by status as a fallback. */
export function pickupFailureOf(error: ApiError): PickupFailure {
  if (error.kind !== "http") return "network";
  switch (error.code) {
    case "pickup_not_found":
      return "not_found";
    case "pickup_expired":
      return "expired";
    case "pickup_not_open":
      return "already_used";
    case "feature_off":
      return "feature_off";
    default:
      return error.status === 404 ? "not_found" : error.status === 410 ? "expired" : "network";
  }
}
