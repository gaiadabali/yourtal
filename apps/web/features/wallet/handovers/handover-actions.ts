"use server";

import type { z } from "zod";
import {
  claimHoldingSchema,
  holdingClaimViewSchema,
  holdingPickupCodeSchema,
  type ClaimMethod,
  type HoldingClaimView,
  type HoldingPickupCode,
} from "@yourtal/contracts/reward/holding-handover";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

const base = (holdingId: string) => `/api/wallet/holdings/${encodeURIComponent(holdingId)}`;

async function post<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
): Promise<ActionResult<T>> {
  return toActionResult(
    await apiFetch(path, schema, {
      method: "POST",
      // A retry of the same tap must not make a second code or claim.
      headers: { "idempotency-key": crypto.randomUUID() },
      ...(body === undefined ? {} : { body }),
    }),
  );
}

/** A one-time counter code for a freebie, gift or prize. The API refuses with its own `code`. */
export async function requestPickupCodeAction(
  holdingId: string,
): Promise<ActionResult<HoldingPickupCode>> {
  return post(`${base(holdingId)}/pickup`, holdingPickupCodeSchema);
}

/** Claims by post or email. The business sees the avatar's details only, chosen by the API. */
export async function claimHoldingAction(
  holdingId: string,
  method: ClaimMethod,
): Promise<ActionResult<HoldingClaimView>> {
  const body = claimHoldingSchema.safeParse({ method });
  if (!body.success) return { ok: false, code: "failed" };
  return post(`${base(holdingId)}/claim`, holdingClaimViewSchema, body.data);
}

/** "I got it": the member confirms the business's post or email arrived. */
export async function confirmReceivedAction(
  holdingId: string,
): Promise<ActionResult<HoldingClaimView>> {
  return post(`${base(holdingId)}/received`, holdingClaimViewSchema);
}
