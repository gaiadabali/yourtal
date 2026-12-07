"use server";

import type { z } from "zod";
import { apiFetch } from "@/lib/api/api-fetch";
import {
  cashRequestViewSchema,
  type CashRequestView,
  type CreateCashRequest,
} from "@yourtal/contracts/reward/wallet-cash";
import {
  outletSpendViewSchema,
  type CreateOutletSpend,
  type OutletSpendView,
} from "@yourtal/contracts/reward/partner-outlet";
import {
  tradeOfferViewSchema,
  type CreateTradeOffer,
  type TradeOfferView,
} from "@yourtal/contracts/reward/trade";
import {
  vaultPrizeSchema,
  type PrizeClaimAction,
  type VaultPrize,
} from "@yourtal/contracts/reward/prize-vault";

/** A refusal's `code` (the API's own, e.g. `below_minimum`), or `failed` for anything else. */
export type WalletPlusResult<T> = { ok: true; value: T } | { ok: false; code: string };

async function post<T>(
  path: string,
  schema: z.ZodType<T>,
  body?: unknown,
): Promise<WalletPlusResult<T>> {
  const result = await apiFetch(path, schema, {
    method: "POST",
    headers: { "idempotency-key": crypto.randomUUID() },
    ...(body === undefined ? {} : { body }),
  });
  if (!result.ok) {
    return { ok: false, code: result.error.kind === "http" ? result.error.code : "failed" };
  }
  return { ok: true, value: result.data };
}

const id = encodeURIComponent;

export async function createCashRequestAction(
  body: CreateCashRequest,
): Promise<WalletPlusResult<CashRequestView>> {
  return post("/api/wallet/cash/requests", cashRequestViewSchema, body);
}

export async function createOutletSpendAction(
  outletId: string,
  body: CreateOutletSpend,
): Promise<WalletPlusResult<OutletSpendView>> {
  return post(`/api/wallet/outlets/${id(outletId)}/spends`, outletSpendViewSchema, body);
}

export async function createTradeOfferAction(
  body: CreateTradeOffer,
): Promise<WalletPlusResult<TradeOfferView>> {
  return post("/api/wallet/trades", tradeOfferViewSchema, body);
}

export type TradeResponse = "accept" | "decline" | "cancel";

export async function respondToTradeAction(
  offerId: string,
  response: TradeResponse,
): Promise<WalletPlusResult<TradeOfferView>> {
  return post(`/api/wallet/trades/${id(offerId)}/${response}`, tradeOfferViewSchema);
}

export async function claimPrizeAction(
  holdingId: string,
  action: PrizeClaimAction["action"],
): Promise<WalletPlusResult<VaultPrize>> {
  return post(`/api/wallet/prizes/${id(holdingId)}/claim`, vaultPrizeSchema, { action });
}
