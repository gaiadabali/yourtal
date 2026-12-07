"use server";

import { openTenderSchema } from "@yourtal/contracts/tender/tender";
import type { OpenTender, PlaceTenderBid } from "@yourtal/contracts/tender/tender";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

/** This business's one offer on a tender. The member behind the tender is never named. */
export async function placeTenderBidAction(
  businessId: string,
  tenderId: string,
  body: PlaceTenderBid,
): Promise<ActionResult<OpenTender>> {
  return toActionResult(
    await apiFetch(
      `/api/${businessId}/studio/tenders/${encodeURIComponent(tenderId)}/bids`,
      openTenderSchema,
      { method: "POST", body },
    ),
  );
}
