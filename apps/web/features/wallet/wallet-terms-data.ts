import "server-only";

import {
  publicWalletTermsSchema,
  type PublicWalletTerms,
} from "@yourtal/contracts/reward/wallet-terms";
import { publicApiFetch } from "@/lib/api/public-api-fetch";

/** How long a stale answer may serve; the page appears (or goes) within this of a switch. */
const TERMS_REVALIDATE_SECONDS = 60;

const UNPUBLISHED: PublicWalletTerms = { published: false, version: null };

/**
 * Whether the legal team's wallet terms are live (WP1-T9, OD-5). An unreachable API reads as
 * unpublished: a page that cannot prove the terms are live must not claim them.
 */
export async function getPublicWalletTerms(): Promise<PublicWalletTerms> {
  const result = await publicApiFetch("/api/public/wallet-terms", publicWalletTermsSchema, {
    revalidate: TERMS_REVALIDATE_SECONDS,
  });
  return result.ok ? result.data : UNPUBLISHED;
}
