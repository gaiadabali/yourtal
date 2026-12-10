import { Module } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { IdentityModule } from "../identity/identity.module";
import { AvatarModule } from "../avatar/avatar.module";
import { AvatarService } from "../avatar/avatar.service";
import { AvatarMailer } from "../avatar/mail/avatar-mailer";
import { AVATAR_INBOX_ENABLED } from "../avatar/inbox/avatar-inbox.tokens";
import { AVATAR_MESSAGES_ENABLED } from "../avatar/messages/avatar-messages.tokens";
import { CompetitionService } from "./competition/competition.service";
import { CompetitionStore } from "./competition/competition.store";
import {
  MemberCompetitionController,
  StudioCompetitionController,
} from "./competition/competition.controller";
import { StaffCompetitionController } from "./competition/staff-competition.controller";
import { GodDrawService } from "./competition/god-draw.service";
import { GodDrawStore } from "./competition/god-draw.store";
import { LibraryController } from "./library/library.controller";
import { CompetitionAttributeLoader, TenderAttributeLoader } from "./offers-attribute-loaders";
import { OffersDb } from "./offers-db";
import { TenderExpiryJob } from "./tender/tender-expiry.job";
import { MemberTenderController, StudioTenderController } from "./tender/tender.controller";
import { TenderService } from "./tender/tender.service";
import { TenderStore } from "./tender/tender.store";

/**
 * docs/16 AB: competitions (avatar-filled entries, the business's draw, GOD's audit), the
 * discount library's purchase-intent search, and the tender. Rewards reach the wallet through
 * the existing `reward.holding` kinds; the tender's voucher is a simulation of its own.
 * `COMPETITIONS_STAGING_MODE` (refused in production) runs competitions without a permit.
 */
@Module({
  imports: [AvatarModule, IdentityModule],
  controllers: [
    StudioCompetitionController,
    MemberCompetitionController,
    StaffCompetitionController,
    LibraryController,
    MemberTenderController,
    StudioTenderController,
  ],
  providers: [
    OffersDb,
    {
      provide: CompetitionService,
      useFactory: (
        db: OffersDb,
        avatars: AvatarService,
        avatarMailer: AvatarMailer,
        config: AppConfig,
        inboxOn: boolean,
        messagesOn: boolean,
      ) =>
        new CompetitionService({
          store: new CompetitionStore(db.pool),
          avatars,
          avatarMailer,
          stagingEnabled:
            config.appEnv !== "production" && config.competitionsStaging?.enabled === true,
          handoversEnabled: config.rewardHandovers?.enabled === true,
          // The same two switches the send route needs: a message lands in the inbox or mailbox.
          messagesEnabled: inboxOn && messagesOn,
        }),
      inject: [
        OffersDb,
        AvatarService,
        AvatarMailer,
        APP_CONFIG,
        AVATAR_INBOX_ENABLED,
        AVATAR_MESSAGES_ENABLED,
      ],
    },
    {
      // WP5-T3: GOD's own draw, off unless GOD_DRAW names a house business.
      provide: GodDrawService,
      useFactory: (
        db: OffersDb,
        competitions: CompetitionService,
        avatars: AvatarService,
        config: AppConfig,
      ) =>
        new GodDrawService({
          competitions,
          store: new CompetitionStore(db.pool),
          godStore: new GodDrawStore(),
          avatars,
          enabled: config.godDraw?.enabled === true,
          houseBusinessId: config.godDraw?.businessId ?? null,
          stagingEnabled:
            config.appEnv !== "production" && config.competitionsStaging?.enabled === true,
        }),
      inject: [OffersDb, CompetitionService, AvatarService, APP_CONFIG],
    },
    {
      provide: TenderService,
      useFactory: (db: OffersDb) => new TenderService(new TenderStore(db.pool)),
      inject: [OffersDb],
    },
    TenderExpiryJob,
    CompetitionAttributeLoader,
    TenderAttributeLoader,
  ],
  exports: [CompetitionAttributeLoader, TenderAttributeLoader, TenderService, GodDrawService],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata
export class OffersModule {}
