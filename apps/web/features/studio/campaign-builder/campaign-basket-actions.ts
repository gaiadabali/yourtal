"use server";

import { apiFetch, type ApiError } from "@/lib/api/api-fetch";
import { studioCompetitionListSchema } from "@yourtal/contracts/competition/competition";
import { cashPoolLedgerSchema, type CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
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

/** `GET .../basket/cash-ledger` (docs/16 AA2): deposit state and the reconciliation rows. */
export async function getCashPoolLedgerLive(
  businessId: string,
  campaignId: string,
): Promise<CampaignBuilderActionResult<CashPoolLedger>> {
  const result = await apiFetch(
    `${basketUrl(businessId, campaignId)}/cash-ledger`,
    cashPoolLedgerSchema,
  );
  return result.ok ? { ok: true, value: result.data } : refusal(result.error);
}

/**
 * `POST .../basket/deposit`: pays the deposit through the simulated rail and returns the new
 * ledger. `upliftMinor` also sets aside the uplift line for partner outlets (WP2, once).
 */
export async function payBasketDepositLive(
  businessId: string,
  campaignId: string,
  upliftMinor?: number,
): Promise<CampaignBuilderActionResult<CashPoolLedger>> {
  const result = await apiFetch(
    `${basketUrl(businessId, campaignId)}/deposit`,
    cashPoolLedgerSchema,
    {
      method: "POST",
      headers: { "idempotency-key": crypto.randomUUID() },
      ...(upliftMinor !== undefined && upliftMinor > 0 ? { body: { upliftMinor } } : {}),
    },
  );
  return result.ok ? { ok: true, value: result.data } : refusal(result.error);
}

/** A competition a basket line may enter: open now, so the API will accept it. */
export interface OpenCompetitionOption {
  readonly competitionId: string;
  readonly title: string;
  readonly closesAt: string;
}

/** `GET /api/:tenantId/studio/competitions`, narrowed to the ones still open (WP5-T2's picker). */
export async function listOpenCompetitionsLive(
  businessId: string,
): Promise<CampaignBuilderActionResult<readonly OpenCompetitionOption[]>> {
  const result = await apiFetch(
    `/api/${businessId}/studio/competitions`,
    studioCompetitionListSchema,
  );
  if (!result.ok) return refusal(result.error);
  const now = Date.now();
  return {
    ok: true,
    value: result.data.competitions
      .filter((c) => c.state === "open" && Date.parse(c.closesAt) > now)
      .map((c) => ({ competitionId: c.competitionId, title: c.title, closesAt: c.closesAt })),
  };
}
