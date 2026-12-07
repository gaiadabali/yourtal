"use server";

import { apiFetch } from "@/lib/api/api-fetch";
import { redeemResultSchema } from "@yourtal/contracts/profile/api";
import { REDEEM_REFUSALS, normaliseCode } from "@yourtal/contracts/participation";
import type { RedeemRefusal, RedeemResult } from "@yourtal/contracts/participation";

export type RedeemOutcome =
  | { ok: true; result: RedeemResult }
  | { ok: false; reason: RedeemRefusal | "signed_out" | "generic" };

/**
 * `POST /api/participation/redeem`. The caller makes one `idempotencyKey` per attempt, so a
 * double tap or a retry after a dropped connection answers the first result instead of making a
 * second redemption. Anything that is not a named refusal becomes "generic": the page words it.
 */
export async function redeemCodeAction(
  code: string,
  idempotencyKey: string,
): Promise<RedeemOutcome> {
  const result = await apiFetch("/api/participation/redeem", redeemResultSchema, {
    method: "POST",
    headers: { "idempotency-key": idempotencyKey },
    body: { code: normaliseCode(code) },
  });
  if (result.ok) return { ok: true, result: result.data };
  const error = result.error;
  if (error.kind === "http") {
    if (error.status === 401) return { ok: false, reason: "signed_out" };
    const refusal = REDEEM_REFUSALS.find((r) => r === error.code);
    if (refusal !== undefined) return { ok: false, reason: refusal };
  }
  return { ok: false, reason: "generic" };
}
