import "server-only";
import { forbidden } from "next/navigation";
import {
  staffOutletSettlementListSchema,
  type OutletSettlementState,
  type StaffOutletSettlementList,
} from "@yourtal/contracts/reward/outlet-settlement";
import { apiFetch } from "@/lib/api/api-fetch";

/** `GET /api/staff/outlet-settlements`: finance only, so any other staff role gets a real 403, not a 500. */
export async function listStaffOutletSettlements(
  state?: OutletSettlementState,
): Promise<StaffOutletSettlementList> {
  const params = state === undefined ? "" : `?state=${state}`;
  const result = await apiFetch(
    `/api/staff/outlet-settlements${params}`,
    staffOutletSettlementListSchema,
  );
  if (result.ok) return result.data;
  if (result.error.kind === "http" && result.error.status === 403) forbidden();
  throw new Error(`Could not load the outlet settlements: ${result.error.message}`);
}
