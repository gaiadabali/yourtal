import "server-only";

import * as z from "zod";
import {
  PAY_OUTCOMES,
  REACH_SIG_PATTERN,
  SPAMBANK_REACH_PREFIX,
  senderPageSchema,
  senderPayResultSchema,
} from "@yourtal/contracts/spambank/reach";
import type { PayOutcome, SenderPage } from "@yourtal/contracts/spambank/reach";
import { OPTOUT_DOMAIN_PATTERN } from "@yourtal/contracts/spambank/staff";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiError } from "@/lib/api/api-fetch";

export type SenderPageState =
  | { readonly status: "ok"; readonly page: SenderPage }
  | { readonly status: "invalid" }
  | { readonly status: "unavailable" };

/** True when both link parts have the shape the API signs, so nothing odd is sent or echoed. */
export function reachLinkWellFormed(domain: string, sig: string): boolean {
  return OPTOUT_DOMAIN_PATTERN.test(domain) && REACH_SIG_PATTERN.test(sig);
}

const linkPath = (domain: string, sig: string): string =>
  `${SPAMBANK_REACH_PREFIX}/${encodeURIComponent(domain)}/${encodeURIComponent(sig)}`;

/** Reads the sender's page. Anonymous: the signature in the path is the whole credential. */
export async function readSenderPage(domain: string, sig: string): Promise<SenderPageState> {
  if (!reachLinkWellFormed(domain, sig)) return { status: "invalid" };
  const result = await apiFetch(linkPath(domain, sig), senderPageSchema, { anonymous: true });
  if (result.ok) return { status: "ok", page: result.data };
  if (result.error.kind === "http" && [400, 403, 404].includes(result.error.status)) {
    // A switched-off feature also answers 404 `not_found`; only `invalid_link` is a bad link.
    return { status: result.error.code === "not_found" ? "unavailable" : "invalid" };
  }
  return { status: "unavailable" };
}

export type SenderPayOutcome = PayOutcome | "invalid_link" | "rate_limited" | "unavailable";

const payOutcomeInBody = z.object({ outcome: z.enum(PAY_OUTCOMES) });

/** A refusal that still carries a pay outcome in its body (`404 {outcome:"not_found"}`). */
function outcomeFromError(error: ApiError): SenderPayOutcome {
  if (error.kind !== "http") return "unavailable";
  const parsed = payOutcomeInBody.safeParse(error.details);
  if (parsed.success) return parsed.data.outcome;
  if (error.status === 429) return "rate_limited";
  if (error.status === 404) return "invalid_link";
  return "unavailable";
}

/** One simulated payment. The key is made by the browser once per press, so a retried click pays once. */
export async function paySenderInvoice(
  domain: string,
  sig: string,
  ref: string,
  idempotencyKey: string,
): Promise<SenderPayOutcome> {
  if (!reachLinkWellFormed(domain, sig)) return "invalid_link";
  const result = await apiFetch(`${linkPath(domain, sig)}/pay`, senderPayResultSchema, {
    method: "POST",
    anonymous: true,
    body: { ref, idempotencyKey },
  });
  return result.ok ? result.data.outcome : outcomeFromError(result.error);
}

export type AppealOutcome =
  "filed" | "not_blocked" | "invalid_link" | "invalid_request" | "rate_limited" | "unavailable";

const appealBody = z.object({ outcome: z.enum(["filed", "not_blocked"]) });

/** Files an appeal: `202 {outcome:"filed"}`, or `409 {outcome:"not_blocked"}` when the block is gone. */
export async function fileSenderAppeal(
  domain: string,
  sig: string,
  contactEmail: string,
  reason: string,
): Promise<AppealOutcome> {
  if (!reachLinkWellFormed(domain, sig)) return "invalid_link";
  const result = await apiFetch(`${linkPath(domain, sig)}/appeal`, appealBody, {
    method: "POST",
    anonymous: true,
    body: { contactEmail, reason },
  });
  if (result.ok) return result.data.outcome;
  const { error } = result;
  if (error.kind !== "http") return "unavailable";
  if (error.status === 409) return "not_blocked";
  if (error.status === 429) return "rate_limited";
  if (error.status === 400) return "invalid_request";
  if (error.status === 404) return "invalid_link";
  return "unavailable";
}
