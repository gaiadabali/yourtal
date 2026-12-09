"use server";

import {
  acceptWalletTermsSchema,
  walletTermsAcceptanceSchema,
  WALLET_TERMS_FEATURES,
  type WalletTermsAcceptance,
  type WalletTermsFeature,
} from "@yourtal/contracts/reward/wallet-terms";
import { apiFetch } from "@/lib/api/api-fetch";
import type { WalletPlusResult } from "./wallet-plus-actions";

const FAILED = { ok: false, code: "failed" } as const;

/** What the member has accepted and which version is live (WP1-T9). */
export async function loadWalletTermsAction(): Promise<WalletPlusResult<WalletTermsAcceptance>> {
  const result = await apiFetch("/api/wallet/terms", walletTermsAcceptanceSchema);
  return result.ok ? { ok: true, value: result.data } : FAILED;
}

/** Accepts the version the member was shown for one feature. A refusal says why, in the API's own code. */
export async function acceptWalletTermsAction(
  feature: WalletTermsFeature,
  version: string,
): Promise<WalletPlusResult<WalletTermsAcceptance>> {
  const body = acceptWalletTermsSchema.safeParse({ version });
  if (!body.success || !WALLET_TERMS_FEATURES.includes(feature)) return FAILED;
  const result = await apiFetch(
    `/api/wallet/terms/${encodeURIComponent(feature)}/accept`,
    walletTermsAcceptanceSchema,
    { method: "POST", body: body.data },
  );
  if (!result.ok) {
    return { ok: false, code: result.error.kind === "http" ? result.error.code : "failed" };
  }
  return { ok: true, value: result.data };
}
