import "server-only";

import {
  studioHandoverListSchema,
  type StudioHandoverList,
  type StudioHandoverTab,
} from "@yourtal/contracts/reward/holding-handover";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/:tenantId/studio/handovers?tab=`: what members claimed by post or email, by stage. */
export function listStudioHandovers(
  businessId: string,
  tab: StudioHandoverTab,
): Promise<ApiResult<StudioHandoverList>> {
  return apiFetch(`/api/${businessId}/studio/handovers?tab=${tab}`, studioHandoverListSchema);
}
