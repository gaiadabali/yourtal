import {
  ConflictException,
  GoneException,
  NotFoundException,
  type HttpException,
} from "@nestjs/common";

const NOT_FOUND = new Set([
  "holding_not_found",
  "claim_not_found",
  "pickup_not_found",
  "handover_not_found",
]);

const MESSAGES: Readonly<Record<string, string>> = {
  feature_off: "Using rewards this way is not available yet.",
  holding_not_found: "No such reward.",
  claim_not_found: "No claim on this reward.",
  pickup_not_found: "No such code at this business.",
  handover_not_found: "No such claim for this business.",
  holding_not_open: "This reward cannot be used now.",
  method_not_allowed: "The business has not turned on that way to receive it.",
  already_claimed: "This reward is already claimed.",
  claim_not_sent: "The business has not marked this as sent yet.",
  claim_not_open: "This claim is already finished.",
  avatar_email_needed: "Your avatar needs an email address first.",
  avatar_po_box_needed: "Your avatar needs a P.O. Box first.",
  pickup_expired: "This code has expired.",
  pickup_not_open: "This code is no longer open.",
};

/** Maps a handover refusal code to its HTTP answer: 404, 410 (expired code) or 409. */
export function handoverRefusal(code: string): HttpException {
  const message = MESSAGES[code] ?? "Refused.";
  if (NOT_FOUND.has(code)) return new NotFoundException({ code, message });
  if (code === "pickup_expired") return new GoneException({ code, message });
  return new ConflictException({ code, message });
}

/** Unwraps a service answer: a refusal code (a string) becomes the HTTP error. */
export function unwrapHandover<T extends object>(result: T | string): T {
  if (typeof result === "string") throw handoverRefusal(result);
  return result;
}
