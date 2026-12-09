import * as z from "zod";

/**
 * Wallet terms (WP1-T9, OD-5). The text is the legal team's, so the gate is off until it is
 * published. When it is on, cash-out, partner-outlet spends and priced trades each need the
 * member to have accepted the CURRENT version for that feature.
 */
export const WALLET_TERMS_FEATURES = ["cash_out", "outlets", "trading"] as const;
export type WalletTermsFeature = (typeof WALLET_TERMS_FEATURES)[number];

/** Refusal codes (HTTP 409): the gate, a stale or wrong version, and accepting what is not live. */
export const WALLET_TERMS_REFUSALS = [
  "terms_not_accepted",
  "terms_version_mismatch",
  "terms_not_published",
] as const;
export type WalletTermsRefusal = (typeof WALLET_TERMS_REFUSALS)[number];

const versionSchema = z.string().min(1).max(40);

/** `GET /api/public/wallet-terms`: version is null while unpublished. */
export const publicWalletTermsSchema = z.object({
  published: z.boolean(),
  version: versionSchema.nullable(),
});
export type PublicWalletTerms = z.infer<typeof publicWalletTermsSchema>;

/** `GET /api/wallet/terms`: per feature, whether the member accepted the current version. */
export const walletTermsAcceptanceSchema = z.object({
  published: z.boolean(),
  version: versionSchema.nullable(),
  features: z.array(z.object({ feature: z.enum(WALLET_TERMS_FEATURES), accepted: z.boolean() })),
});
export type WalletTermsAcceptance = z.infer<typeof walletTermsAcceptanceSchema>;

/** `POST /api/wallet/terms/:feature/accept`: the version the member read. */
export const acceptWalletTermsSchema = z.object({ version: versionSchema });
export type AcceptWalletTerms = z.infer<typeof acceptWalletTermsSchema>;
