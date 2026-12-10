import type { CounterOutletSpendResult } from "@yourtal/contracts/reward/partner-outlet";
import type { ApiError } from "@/lib/api/api-fetch";

/** Why a cash spend could not be taken off the bill, as the counter words it. */
export type OutletSpendFailure =
  "not_found" | "expired" | "already_used" | "closed" | "insufficient_cash" | "network" | "offline";

/** The spend being confirmed: the code that was typed, what it is worth, and the capture's own key. */
export interface OutletSpendDraft {
  code: string;
  result: CounterOutletSpendResult;
  /** Minted once per lookup and reused on a retry, so a retried confirm never takes it off twice. */
  captureKey: string;
}

/** One screen per step; no step shows "recorded" before the capture has answered. */
export type MerchantOutletSpendStep =
  | { step: "identify" }
  | { step: "looking_up" }
  | ({ step: "found" } & OutletSpendDraft)
  | ({ step: "processing" } & OutletSpendDraft)
  | { step: "done"; result: CounterOutletSpendResult }
  /** `draft` is kept only where a retry of the same capture makes sense (a dropped connection). */
  | { step: "failed"; failure: OutletSpendFailure; draft: OutletSpendDraft | null };

/** A spend this device took off a bill since the screen opened, for Today's log. */
export interface OutletSpendLogEntry {
  spendId: string;
  outletName: string;
  currency: CounterOutletSpendResult["funding"]["currency"];
  /** What was taken off the bill. */
  counterValueMinor: number;
  capturedAt: string;
}

/** The API's own codes (`counter-outlet-spend.controller.ts`), by status as a fallback. */
export function outletSpendFailureOf(error: ApiError): OutletSpendFailure {
  if (error.kind !== "http") return "network";
  switch (error.code) {
    case "spend_not_found":
      return "not_found";
    case "spend_expired":
      return "expired";
    case "spend_not_open":
      return "already_used";
    case "insufficient_cash":
      return "insufficient_cash";
    default:
      return error.status === 404 ? "not_found" : error.status === 410 ? "expired" : "network";
  }
}

/** A lookup that finds the spend already closed: captured is "already used", the rest "closed". */
export function failureOfClosedState(
  state: CounterOutletSpendResult["state"],
): OutletSpendFailure | null {
  switch (state) {
    case "issued":
      return null;
    case "captured":
      return "already_used";
    case "expired":
      return "expired";
    case "cancelled":
      return "closed";
  }
}
