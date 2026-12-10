"use server";

import { randomUUID } from "node:crypto";
import {
  staffOutletSettlementSchema,
  type StaffOutletSettlement,
} from "@yourtal/contracts/reward/outlet-settlement";
import { apiFetch } from "@/lib/api/api-fetch";

export type ApproveOutletSettlementResult =
  | { readonly ok: true; readonly settlement: StaffOutletSettlement }
  | { readonly ok: false; readonly status: number | null; readonly code: string };

/** WP2-T5: finance approves one settlement; the response is the updated row. */
export async function approveOutletSettlementAction(
  settlementId: string,
): Promise<ApproveOutletSettlementResult> {
  const result = await apiFetch(
    `/api/staff/outlet-settlements/${encodeURIComponent(settlementId)}/approve`,
    staffOutletSettlementSchema,
    { method: "POST", headers: { "idempotency-key": randomUUID() } },
  );
  if (result.ok) return { ok: true, settlement: result.data };
  return result.error.kind === "http"
    ? { ok: false, status: result.error.status, code: result.error.code }
    : { ok: false, status: null, code: "failed" };
}
