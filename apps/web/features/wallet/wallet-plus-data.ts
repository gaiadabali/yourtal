import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";
import { z } from "zod";
import {
  memberPayoutAccountViewSchema,
  walletCashDetailSchema,
  type MemberPayoutAccountView,
  type WalletCashDetail,
} from "@yourtal/contracts/reward/wallet-cash";
import {
  walletActivitySchema,
  type WalletActivity,
} from "@yourtal/contracts/reward/wallet-activity";
import {
  outletSpendViewSchema,
  partnerOutletListSchema,
  type OutletSpendView,
  type PartnerOutletList,
} from "@yourtal/contracts/reward/partner-outlet";
import { tradeOfferListSchema, type TradeOfferList } from "@yourtal/contracts/reward/trade";
import { prizeVaultSchema, type PrizeVault } from "@yourtal/contracts/reward/prize-vault";

/** Read side of the wallet's cash, outlets, trades and prize vault (docs/16 AA). All uncached, owner-only. */
export function getWalletCash(): Promise<ApiResult<WalletCashDetail>> {
  return apiFetch("/api/wallet/cash", walletCashDetailSchema);
}

/**
 * What the cash page does with the member's payout account (WP1-T5). Any 4xx hides the card:
 * `feature_off` (the book rail, the default) and `not_in_region` (Indonesia) are the usual ones.
 * Only a provider or network failure shows the card as unavailable.
 */
export type PayoutAccountState =
  { kind: "hidden" } | { kind: "view"; view: MemberPayoutAccountView } | { kind: "unavailable" };

export async function getPayoutAccountState(): Promise<PayoutAccountState> {
  const result = await apiFetch("/api/wallet/cash/payout-account", memberPayoutAccountViewSchema);
  if (result.ok) return { kind: "view", view: result.data };
  const { error } = result;
  return error.kind === "http" && error.status < 500 ? { kind: "hidden" } : { kind: "unavailable" };
}

export function getWalletActivity(): Promise<ApiResult<WalletActivity>> {
  return apiFetch("/api/wallet/activity", walletActivitySchema);
}

export function listPartnerOutlets(): Promise<ApiResult<PartnerOutletList>> {
  return apiFetch("/api/wallet/outlets", partnerOutletListSchema);
}

export function listOutletSpends(): Promise<ApiResult<{ spends: OutletSpendView[] }>> {
  return apiFetch(
    "/api/wallet/outlet-spends",
    z.object({ spends: z.array(outletSpendViewSchema) }),
  );
}

export function listTradeOffers(): Promise<ApiResult<TradeOfferList>> {
  return apiFetch("/api/wallet/trades", tradeOfferListSchema);
}

export function getPrizeVault(): Promise<ApiResult<PrizeVault>> {
  return apiFetch("/api/wallet/prizes", prizeVaultSchema);
}
