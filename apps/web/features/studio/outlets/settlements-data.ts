import "server-only";

import {
  studioOutletSettlementsSchema,
  type StudioOutletSettlements,
} from "@yourtal/contracts/reward/outlet-settlement";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/:tenantId/studio/outlet-settlements`: the business's own weekly settlements. */
export function listStudioOutletSettlements(
  businessId: string,
): Promise<ApiResult<StudioOutletSettlements>> {
  return apiFetch(`/api/${businessId}/studio/outlet-settlements`, studioOutletSettlementsSchema);
}
