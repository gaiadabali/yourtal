import "server-only";

import {
  librarySearchResultSchema,
  type LibrarySearchResult,
} from "@yourtal/contracts/library/library-search";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/store/library/search`: coupons that fit what the member is about to buy. */
export function searchLibrary(
  q: string,
  district: string | undefined,
): Promise<ApiResult<LibrarySearchResult>> {
  const params = new URLSearchParams({ q });
  if (district) params.set("district", district);
  return apiFetch(`/api/store/library/search?${params.toString()}`, librarySearchResultSchema);
}
