import "server-only";

import {
  memberTenderListSchema,
  memberTenderSchema,
  tenderAwardListSchema,
  type MemberTender,
  type MemberTenderList,
  type TenderAwardList,
} from "@yourtal/contracts/tender/tender";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/tenders`: the caller's tenders and their offers, newest first. */
export function listTenders(): Promise<ApiResult<MemberTenderList>> {
  return apiFetch("/api/tenders", memberTenderListSchema);
}

/** One of the caller's tenders, with its offers lowest price first. */
export function getTender(id: string): Promise<ApiResult<MemberTender>> {
  return apiFetch(`/api/tenders/${encodeURIComponent(id)}`, memberTenderSchema);
}

/** `GET /api/tenders/awards`: the simulated vouchers won through tenders. */
export function listTenderAwards(): Promise<ApiResult<TenderAwardList>> {
  return apiFetch("/api/tenders/awards", tenderAwardListSchema);
}
