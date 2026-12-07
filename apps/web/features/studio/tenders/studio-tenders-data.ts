import "server-only";

import { openTenderListSchema, type OpenTenderList } from "@yourtal/contracts/tender/tender";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/:tenantId/studio/tenders`: open tenders a counter business may bid on. */
export function listOpenTenders(
  businessId: string,
  category?: string,
): Promise<ApiResult<OpenTenderList>> {
  const query = category ? `?category=${encodeURIComponent(category)}` : "";
  return apiFetch(`/api/${businessId}/studio/tenders${query}`, openTenderListSchema);
}
