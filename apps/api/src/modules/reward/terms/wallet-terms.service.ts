import { Inject, Injectable } from "@nestjs/common";
import { sql } from "drizzle-orm";
import {
  WALLET_TERMS_FEATURES,
  type PublicWalletTerms,
  type WalletTermsAcceptance,
  type WalletTermsFeature,
} from "@yourtal/contracts/reward/wallet-terms";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB } from "../../campaign/campaign.module";
import {
  USER_PROFILE_REPOSITORY,
  type UserProfileRepository,
} from "../../identity/persistence/user-profile.repository";
import { WALLET_TERMS_SETTINGS, type WalletTermsSettings } from "./wallet-terms.tokens";

export type WalletTermsError = "no_profile" | "terms_not_published" | "terms_version_mismatch";

/**
 * Wallet terms (WP1-T9, OD-5): which version is live and who accepted it, per feature. While
 * unpublished nothing is gated. A member accepts the CURRENT version only; a new version asks
 * everyone again, because acceptance is keyed by (member, feature, version).
 */
@Injectable()
export class WalletTermsService {
  constructor(
    @Inject(CAMPAIGN_DB) private readonly db: AppDb,
    @Inject(WALLET_TERMS_SETTINGS) private readonly settings: WalletTermsSettings,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
  ) {}

  publicStatus(): PublicWalletTerms {
    return { published: this.settings.published, version: this.settings.version };
  }

  async status(userId: string): Promise<WalletTermsAcceptance> {
    const accepted = await this.acceptedFeatures(userId);
    return {
      ...this.publicStatus(),
      features: WALLET_TERMS_FEATURES.map((feature) => ({
        feature,
        accepted: accepted.has(feature),
      })),
    };
  }

  async accept(
    userId: string,
    feature: WalletTermsFeature,
    version: string,
  ): Promise<WalletTermsAcceptance | WalletTermsError> {
    if (!this.settings.published || this.settings.version === null) return "terms_not_published";
    if (version !== this.settings.version) return "terms_version_mismatch";
    const profile = await this.profiles.findByUserId(userId);
    if (profile === null) return "no_profile";
    await this.db.execute(sql`
      INSERT INTO reward.terms_acceptance (user_id, region, feature, version)
      VALUES (${userId}, ${profile.region}, ${feature}, ${version})
      ON CONFLICT (user_id, feature, version) DO NOTHING`);
    return this.status(userId);
  }

  /** The gate the money paths call: null to carry on, or the refusal code. Never blocks while unpublished. */
  async gate(userId: string, feature: WalletTermsFeature): Promise<"terms_not_accepted" | null> {
    if (!this.settings.published) return null;
    return (await this.acceptedFeatures(userId)).has(feature) ? null : "terms_not_accepted";
  }

  private async acceptedFeatures(userId: string): Promise<Set<WalletTermsFeature>> {
    if (!this.settings.published || this.settings.version === null) return new Set();
    const rows = await this.db.execute<{ feature: WalletTermsFeature }>(sql`
      SELECT feature FROM reward.terms_acceptance
       WHERE user_id = ${userId} AND version = ${this.settings.version}`);
    return new Set(rows.rows.map((row) => row.feature));
  }
}
