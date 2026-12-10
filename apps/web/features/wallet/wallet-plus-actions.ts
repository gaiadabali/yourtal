"use server";

import type { z } from "zod";
import { apiFetch } from "@/lib/api/api-fetch";
import {
  cashRequestViewSchema,
  createCashRequestSchema,
  payoutAccountLinkSchema,
  type CashRequestView,
} from "@yourtal/contracts/reward/wallet-cash";
import {
  createOutletSpendSchema,
  outletSpendViewSchema,
  type OutletSpendView,
} from "@yourtal/contracts/reward/partner-outlet";
import {
  counterTradeOfferSchema,
  createTradeOfferSchema,
  tradeOfferViewSchema,
  type TradeItemKind,
  type TradeOfferView,
} from "@yourtal/contracts/reward/trade";
import {
  vaultPrizeSchema,
  type PrizeClaimAction,
  type VaultPrize,
} from "@yourtal/contracts/reward/prize-vault";

/** A refusal's `code` (the API's own, e.g. `below_minimum`), or `failed` for anything else. */
export type WalletPlusResult<T> = { ok: true; value: T } | { ok: false; code: string };

/** Validates a client's plain numbers against the contract before they are sent: a bad body never leaves the server. */
function checked<T>(schema: z.ZodType<T>, body: unknown): T | null {
  const parsed = schema.safeParse(body);
  return parsed.success ? parsed.data : null;
}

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
const INVALID = { ok: false, code: "failed" } as const;

export async function createCashRequestAction(input: {
  direction: "top_up" | "cash_out";
  amountMinor: number;
}): Promise<WalletPlusResult<CashRequestView>> {
  const body = checked(createCashRequestSchema, input);
  return body ? post("/api/wallet/cash/requests", cashRequestViewSchema, body) : INVALID;
}

/**
 * The processor's page for the member's bank details (WP1-T5). Not value-moving, so no idempotency
 * key. The client navigates to the url; the processor sends the member back to `/wallet/cash`.
 */
export async function startPayoutAccountLinkAction(): Promise<WalletPlusResult<{ url: string }>> {
  const result = await apiFetch("/api/wallet/cash/payout-account/link", payoutAccountLinkSchema, {
    method: "POST",
  });
  if (!result.ok) {
    return { ok: false, code: result.error.kind === "http" ? result.error.code : "failed" };
  }
  // Only a web address is ever navigated to, whatever the API sent.
  const protocol = new URL(result.data.url).protocol;
  return protocol === "https:" || protocol === "http:"
    ? { ok: true, value: { url: result.data.url } }
    : INVALID;
}

export async function createOutletSpendAction(
  outletId: string,
  input: { amountMinor: number },
): Promise<WalletPlusResult<OutletSpendView>> {
  const body = checked(createOutletSpendSchema, input);
  return body
    ? post(`/api/wallet/outlets/${id(outletId)}/spends`, outletSpendViewSchema, body)
    : INVALID;
}

export async function createTradeOfferAction(input: {
  itemKind: TradeItemKind;
  itemId: string;
  recipientAvatarName: string;
  /** Null for a transfer; a price in minor units for a sale. */
  priceMinor: number | null;
  /** True for a swap: no price, and only a prize, instant gift or freebie. */
  swap?: boolean;
}): Promise<WalletPlusResult<TradeOfferView>> {
  const body = checked(createTradeOfferSchema, input);
  return body ? post("/api/wallet/trades", tradeOfferViewSchema, body) : INVALID;
}

/** The recipient answers a swap with one of their own holdings. */
export async function counterTradeAction(
  offerId: string,
  holdingId: string,
): Promise<WalletPlusResult<TradeOfferView>> {
  const body = checked(counterTradeOfferSchema, { holdingId });
  return body
    ? post(`/api/wallet/trades/${id(offerId)}/counter`, tradeOfferViewSchema, body)
    : INVALID;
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
