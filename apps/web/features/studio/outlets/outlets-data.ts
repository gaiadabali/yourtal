import "server-only";

import {
  studioOutletListSchema,
  type StudioOutletList,
} from "@yourtal/contracts/reward/studio-outlet";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/:tenantId/studio/outlets`: the business's partner outlets. */
export function listStudioOutlets(businessId: string): Promise<ApiResult<StudioOutletList>> {
  return apiFetch(`/api/${businessId}/studio/outlets`, studioOutletListSchema);
}
