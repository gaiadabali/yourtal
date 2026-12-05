"use server";

import { apiFetch, type ApiError } from "@/lib/api/api-fetch";
import {
  rewardBasketSchema,
  type RewardBasket,
  type SetRewardBasket,
} from "@yourtal/contracts/reward/reward-basket";
import type { CampaignBuilderActionResult } from "./campaign-builder-actions";

function refusal(error: ApiError): CampaignBuilderActionResult<never> {
  if (error.kind !== "http") return { ok: false, message: error.message };
  return {
    ok: false,
    message: error.message,
    code: error.code,
    ...(error.details === undefined ? {} : { details: { ...error.details } }),
  };
}

const basketUrl = (businessId: string, campaignId: string) =>
  `/api/${businessId}/studio/campaigns/${campaignId}/basket`;

/** `GET .../basket` (docs/16 X): the campaign's reward basket, empty when none was set. */
export async function getRewardBasketLive(
  businessId: string,
  campaignId: string,
): Promise<CampaignBuilderActionResult<RewardBasket>> {
  const result = await apiFetch(basketUrl(businessId, campaignId), rewardBasketSchema);
  return result.ok ? { ok: true, value: result.data } : refusal(result.error);
}

/** `PUT .../basket`: replaces the whole basket. Drafts only; cash only while simulated. */
export async function setRewardBasketLive(
  businessId: string,
  campaignId: string,
  body: SetRewardBasket,
): Promise<CampaignBuilderActionResult<RewardBasket>> {
  const result = await apiFetch(basketUrl(businessId, campaignId), rewardBasketSchema, {
    method: "PUT",
    body,
  });
  return result.ok ? { ok: true, value: result.data } : refusal(result.error);
}
