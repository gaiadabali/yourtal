"use server";

import { memberReachOverviewSchema, voteResultSchema } from "@yourtal/contracts/spambank/reach";
import type { MemberReachOverview, VoteResult } from "@yourtal/contracts/spambank/reach";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";

/**
 * Server Actions for the member's pay-to-reach screen. Each returns the `ApiResult` plainly: the
 * client leaf reads `.ok` and `.error.code` and words the failure itself. None of these moves money
 * (the price and the votes are settings), so no idempotency key is sent.
 */

export async function setReachPriceAction(
  amountMinor: number,
): Promise<ApiResult<MemberReachOverview>> {
  return apiFetch("/api/spambank/me/reach/price", memberReachOverviewSchema, {
    method: "PUT",
    body: { amountMinor },
  });
}

const votePath = (domain: string): string =>
  `/api/spambank/me/reach/senders/${encodeURIComponent(domain)}/vote`;

export async function voteToBlockAction(domain: string): Promise<ApiResult<VoteResult>> {
  return apiFetch(votePath(domain), voteResultSchema, { method: "PUT" });
}

export async function withdrawVoteAction(domain: string): Promise<ApiResult<VoteResult>> {
  return apiFetch(votePath(domain), voteResultSchema, { method: "DELETE" });
}
