import "server-only";
import { forbidden } from "next/navigation";
import { staffCashOutListSchema, type StaffCashOutList } from "@yourtal/contracts/staff/cash-outs";
import type { CashRequestState } from "@yourtal/contracts/reward/wallet-cash";
import { apiFetch } from "@/lib/api/api-fetch";

/** `GET /api/staff/cash-outs`: finance only, so any other staff role gets a real 403, not a 500. */
export async function listStaffCashOuts(state?: CashRequestState): Promise<StaffCashOutList> {
  const params = state === undefined ? "" : `?state=${state}`;
  const result = await apiFetch(`/api/staff/cash-outs${params}`, staffCashOutListSchema);
  if (result.ok) return result.data;
  if (result.error.kind === "http" && result.error.status === 403) forbidden();
  throw new Error(`Could not load the cash-out queue: ${result.error.message}`);
}
