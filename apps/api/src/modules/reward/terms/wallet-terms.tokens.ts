import type { FactoryProvider } from "@nestjs/common";
import { APP_CONFIG } from "../../../config/app-config.module";
import type { AppConfig } from "../../../config/app-config";

/** WP1-T9 (OD-5): whether the wallet terms are live, and which version. */
export interface WalletTermsSettings {
  readonly published: boolean;
  readonly version: string | null;
}

export const WALLET_TERMS_SETTINGS = Symbol("WALLET_TERMS_SETTINGS");

/** Published only with a version, so a half-set config can never gate anyone. */
export const walletTermsSettingsProvider: FactoryProvider<WalletTermsSettings> = {
  provide: WALLET_TERMS_SETTINGS,
  useFactory: (config: AppConfig): WalletTermsSettings => {
    const version = config.walletTerms?.version ?? null;
    const published = config.walletTerms?.published === true && version !== null;
    return { published, version: published ? version : null };
  },
  inject: [APP_CONFIG],
};
