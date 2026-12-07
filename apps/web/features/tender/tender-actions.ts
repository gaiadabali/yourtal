"use server";

import { memberTenderSchema } from "@yourtal/contracts/tender/tender";
import type { MemberTender, PostTender } from "@yourtal/contracts/tender/tender";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

/**
 * Put a purchase up for offers. The body is built by the form in minor units; the API validates
 * it again (the server owns every amount).
 */
export async function postTenderAction(body: PostTender): Promise<ActionResult<MemberTender>> {
  return toActionResult(
    await apiFetch("/api/tenders", memberTenderSchema, { method: "POST", body }),
  );
}

/** Accept one offer: it becomes a simulated voucher in the wallet. */
export async function acceptOfferAction(
  tenderId: string,
  bidId: string,
): Promise<ActionResult<MemberTender>> {
  return toActionResult(
    await apiFetch(`/api/tenders/${encodeURIComponent(tenderId)}/accept`, memberTenderSchema, {
      method: "POST",
      body: { bidId },
    }),
  );
}
