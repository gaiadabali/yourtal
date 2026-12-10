"use server";

import {
  studioOutletSchema,
  type CreateStudioOutlet,
  type StudioOutlet,
  type UpdateStudioOutlet,
} from "@yourtal/contracts/reward/studio-outlet";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

const base = (businessId: string) => `/api/${businessId}/studio/outlets`;

export async function createOutletAction(
  businessId: string,
  body: CreateStudioOutlet,
): Promise<ActionResult<StudioOutlet>> {
  return toActionResult(
    await apiFetch(base(businessId), studioOutletSchema, { method: "POST", body }),
  );
}

/** Change any of an outlet's fields, or switch it on or off with `{ active }`. */
export async function updateOutletAction(
  businessId: string,
  outletId: string,
  body: UpdateStudioOutlet,
): Promise<ActionResult<StudioOutlet>> {
  return toActionResult(
    await apiFetch(`${base(businessId)}/${encodeURIComponent(outletId)}`, studioOutletSchema, {
      method: "PATCH",
      body,
    }),
  );
}
