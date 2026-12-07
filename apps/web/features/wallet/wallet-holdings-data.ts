import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";
import {
  walletHoldingsSchema,
  type WalletHoldings,
} from "@yourtal/contracts/reward/wallet-holdings";

/** docs/16 X6: everything the member holds, grouped by kind. */
export function getWalletHoldings(): Promise<ApiResult<WalletHoldings>> {
  return apiFetch("/api/wallet/holdings", walletHoldingsSchema);
}
