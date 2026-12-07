import { Module } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { CAMPAIGN_DB, CampaignModule } from "../campaign/campaign.module";
import { IdentityModule } from "../identity/identity.module";
import { CAMPAIGN_DRAFT_REPOSITORY } from "../studio/persistence/campaign-draft.repository";
import { DrizzleCampaignDraftRepository } from "../studio/persistence/drizzle-campaign-draft.repository";
import { ParticipationCodesController } from "./participation-codes.controller";
import { PARTICIPATION_CODE_KEY, participationCodeKey } from "./participation-codes";
import {
  DrizzleParticipationRepository,
  PARTICIPATION_REPOSITORY,
} from "./persistence/participation.repository";
import { RedeemController } from "./redeem.controller";

/**
 * Every-channel participation (owner 2026-12-07): Studio's code batches and
 * the member's redeem route. The repository is exported for the watch
 * session, which attaches a verified redemption when the member opens the
 * campaign and completes it when the reward settles.
 */
@Module({
  imports: [CampaignModule, IdentityModule],
  controllers: [ParticipationCodesController, RedeemController],
  providers: [
    {
      provide: PARTICIPATION_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleParticipationRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: CAMPAIGN_DRAFT_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleCampaignDraftRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: PARTICIPATION_CODE_KEY,
      useFactory: (config: AppConfig): Buffer => {
        const secret = config.ledger.rewardAttestationSecret;
        if (secret === undefined || secret === "") {
          throw new Error("REWARD_ATTESTATION_SECRET is required to key participation codes.");
        }
        return participationCodeKey(secret);
      },
      inject: [APP_CONFIG],
    },
  ],
  exports: [PARTICIPATION_REPOSITORY],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class ParticipationModule {}
