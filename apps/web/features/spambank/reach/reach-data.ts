import "server-only";

import { cache } from "react";
import { memberReachOverviewSchema, memberSendersSchema } from "@yourtal/contracts/spambank/reach";
import type { MemberReachOverview, MemberSenders } from "@yourtal/contracts/spambank/reach";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/spambank/me/reach`: price, earnings and invoices. A 409 `not_enabled` means no mailbox yet. */
export const getMemberReach = cache((): Promise<ApiResult<MemberReachOverview>> =>
  apiFetch("/api/spambank/me/reach", memberReachOverviewSchema),
);

/** `GET /api/spambank/me/reach/senders`: who mailed this person, and the group's state for each. */
export const getMemberSenders = cache((): Promise<ApiResult<MemberSenders>> =>
  apiFetch("/api/spambank/me/reach/senders", memberSendersSchema),
);

/** True when the API says the person has no mailbox yet. */
export function isNotEnabled(result: ApiResult<unknown>): boolean {
  return !result.ok && result.error.kind === "http" && result.error.code === "not_enabled";
}
