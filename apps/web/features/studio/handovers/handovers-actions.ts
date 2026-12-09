"use server";

import {
  studioHandoverSchema,
  type StudioHandover,
} from "@yourtal/contracts/reward/holding-handover";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

/** The business has sent it: the member sees "On its way" and can confirm it arrived. */
export async function markHandoverSentAction(
  businessId: string,
  holdingId: string,
): Promise<ActionResult<StudioHandover>> {
  return toActionResult(
    await apiFetch(
      `/api/${businessId}/studio/handovers/${encodeURIComponent(holdingId)}/sent`,
      studioHandoverSchema,
      { method: "POST" },
    ),
  );
}
