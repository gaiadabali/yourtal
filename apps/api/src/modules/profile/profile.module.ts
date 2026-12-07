import { Module } from "@nestjs/common";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { RateLimitModule } from "../../shared/rate-limit/rate-limit.module";
import { SettingsModule } from "../../shared/settings/settings.module";
import { CAMPAIGN_DB, CampaignModule } from "../campaign/campaign.module";
import { IdentityModule } from "../identity/identity.module";
import { CONSENT_RECORD_REPOSITORY } from "../me/persistence/consent-record.repository";
import { DrizzleConsentRecordRepository } from "../me/persistence/consent-record.repository";
import { PartnerAuthGuard } from "../partners/partner-auth.guard";
import { PartnerRateLimitGuard } from "../partners/partner-rate-limit.guard";
import { PARTNER_CREDENTIAL_REPOSITORY } from "../partners/persistence/partner-credential.repository";
import { DrizzlePartnerCredentialRepository } from "../partners/persistence/drizzle-partner-credential.repository";
import { AudienceEstimateController, AudienceReach } from "./audience-estimate.controller";
import { PartnerProfileController } from "./partner-profile.controller";
import { DrizzleProfileRepository, PROFILE_REPOSITORY } from "./persistence/profile.repository";
import { ProfileController } from "./profile.controller";
import { ProfileLevelService } from "./profile-level.service";

/**
 * The levelled profile (owner 2026-12-07): the member's own profile screen,
 * the signed partner intake from FTR, SnapApps and SpamBank, and Studio's
 * audience estimate. `ProfileLevelService` and `AudienceReach` are exported
 * for the watch (uplift), the feed (targeting) and Studio (submit floor).
 */
@Module({
  imports: [CampaignModule, IdentityModule, SettingsModule, RateLimitModule],
  controllers: [ProfileController, PartnerProfileController, AudienceEstimateController],
  providers: [
    ProfileLevelService,
    AudienceReach,
    PartnerAuthGuard,
    PartnerRateLimitGuard,
    {
      provide: PROFILE_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleProfileRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: CONSENT_RECORD_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleConsentRecordRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: PARTNER_CREDENTIAL_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzlePartnerCredentialRepository(db),
      inject: [CAMPAIGN_DB],
    },
  ],
  exports: [ProfileLevelService, AudienceReach, PROFILE_REPOSITORY],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class ProfileModule {}
