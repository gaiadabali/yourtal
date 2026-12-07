import "server-only";

import {
  studioCompetitionListSchema,
  type StudioCompetitionList,
} from "@yourtal/contracts/competition/competition";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/:tenantId/studio/competitions`: the business's competitions and whether it may run them. */
export function listStudioCompetitions(
  businessId: string,
): Promise<ApiResult<StudioCompetitionList>> {
  return apiFetch(`/api/${businessId}/studio/competitions`, studioCompetitionListSchema);
}
