import { ProfileModule } from "../profile/profile.module";
import { ParticipationModule } from "../participation/participation.module";
import {
  DrizzleSessionExtrasRepository,
  SESSION_EXTRAS_REPOSITORY,
} from "./persistence/session-extras.repository";
import { Module } from "@nestjs/common";
import { createPool } from "../../shared/persistence/create-pool";
import { AuthzModule } from "../../shared/authz/authz.module";
import { PdpClientModule } from "../../shared/pdp/pdp-client.module";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { SettingsModule } from "../../shared/settings/settings.module";
import { CampaignModule, CAMPAIGN_DB } from "../campaign/campaign.module";
import { IdentityModule } from "../identity/identity.module";
import { WalletModule } from "../wallet/wallet.module";
import { WatchCompletionHookModule } from "../me/watch-completion-hook.module";
import { EarningCheckModule } from "../auth/earning-check/earning-check.module";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import {
  DrizzleWatchSessionRepository,
  WATCH_SESSION_REPOSITORY,
} from "./persistence/drizzle-watch-session.repository";
import { WatchController } from "./watch.controller";
import { CampaignViewAttributeLoader } from "./campaign-view-attribute-loader";
import { DELIVERY_COVERAGE_READER } from "./delivery-coverage";
import { RealDeliveryCoverageReader } from "../../shared/delivery-log/delivery-coverage-reader";
import { CHECKPOINT_SECRET } from "./checkpoint/checkpoint.service";
import { REWARD_ATTESTATION_SECRET } from "./reward-attestation-secret";
import { MANIFEST_SIGNING_SECRET } from "./media/manifest-signing-secret";
import {
  DrizzleQuestionBankRepository,
  QUESTION_BANK_REPOSITORY,
} from "./question/question-bank.repository";
import {
  DrizzleQuizAttemptRepository,
  QUIZ_ATTEMPT_REPOSITORY,
} from "./retry/quiz-attempt.repository";
import { QuizRetryController } from "./retry/quiz-retry.controller";
import { QuizRetryService } from "./retry/quiz-retry.service";
import { RetryReserve } from "./retry/retry-reserve";
import { RetrySubmission } from "./retry/retry-submission";
import { BasketDeliveryModule } from "../reward/delivery/basket-delivery.module";
import { BasketDelivery } from "../reward/delivery/basket-delivery.service";
import { BASKET_DELIVERY } from "./basket-delivery-port";
// 11.2.b: Open Viewing's anonymous session — its own controller/repository,
// deliberately never touching WATCH_SESSION_REPOSITORY or the ledger. See
// open-view-session.controller.ts's own header.
import { OpenViewSessionController } from "./open-view/open-view-session.controller";
import {
  DrizzleOpenViewSessionRepository,
  OPEN_VIEW_SESSION_REPOSITORY,
} from "./open-view/open-view-session.repository";

/**
 * Watch sessions. YT-0553, 5.1-5.3.
 *
 * Imports `CampaignModule` rather than re-reading campaigns itself: a
 * session's duration, terms version and liveness are all facts about a
 * campaign, and a second way to read them is a second place they can be
 * wrong. It reuses that module's database handle for the same reason one
 * pool is better than two.
 *
 * Imports `IdentityModule` (for `USER_PROFILE_REPOSITORY` — region and
 * trust tier, the same pattern `CheckoutController` already uses) and
 * `WalletModule` (for `LEDGER_INTERNAL_CLIENT` — the allocation hold at
 * start, `grantReward` at completion) rather than opening either a second
 * time.
 */
@Module({
  imports: [
    AuthzModule,
    // Owner 2026-12-07: the profile uplift at session start, and code-channel sessions.
    ProfileModule,
    ParticipationModule,
    PdpClientModule,
    CampaignModule,
    IdentityModule,
    WalletModule,
    SettingsModule,
    // 11.5.g: the real streak-grant listener (5.5.d), replacing the local
    // no-op — see watch-completion-hook.module.ts's own header for why this
    // is imported rather than `MeModule` directly.
    WatchCompletionHookModule,
    // F126: the identity check before a session may earn.
    EarningCheckModule,
    // docs/16 AA1: the reward basket, delivered after each paid score.
    BasketDeliveryModule,
  ],
  controllers: [WatchController, OpenViewSessionController, QuizRetryController],
  providers: [
    // Best-score retries (owner decision 2026-12-04).
    {
      provide: QUIZ_ATTEMPT_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleQuizAttemptRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: QUESTION_BANK_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleQuestionBankRepository(db),
      inject: [CAMPAIGN_DB],
    },
    RetryReserve,
    QuizRetryService,
    RetrySubmission,
    { provide: BASKET_DELIVERY, useExisting: BasketDelivery },
    {
      provide: WATCH_SESSION_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleWatchSessionRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: OPEN_VIEW_SESSION_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleOpenViewSessionRepository(db),
      inject: [CAMPAIGN_DB],
    },
    CampaignViewAttributeLoader,
    {
      provide: SESSION_EXTRAS_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleSessionExtrasRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: REWARD_ATTESTATION_SECRET,
      useFactory: (config: AppConfig): string => {
        const secret = config.ledger.rewardAttestationSecret;
        if (secret === undefined || secret === "") {
          throw new Error(
            "REWARD_ATTESTATION_SECRET is required to sign completion attestations (4.4.c).",
          );
        }
        return secret;
      },
      inject: [APP_CONFIG],
    },
    {
      // 11.5.f: the real reader (10.4.c's platform.delivery_log
      // cross-check). `AppDb`'s own type strips drizzle's `$client` escape
      // hatch (`createAppDb`'s explicit return annotation), so this opens
      // its own small `pg.Pool` from the same `DATABASE_URL` rather than
      // reaching past that type — the same "each module its own pool"
      // pattern `CAMPAIGN_DB`'s own factory follows. StubDeliveryCoverageReader
      // is dead from here; delete it once nothing else depends on it.
      provide: DELIVERY_COVERAGE_READER,
      useFactory: (config: AppConfig) =>
        new RealDeliveryCoverageReader(createPool(config.databaseUrl)),
      inject: [APP_CONFIG],
    },
    {
      // 5.6.a: signs the per-session manifest URL with the same secret
      // `HlsAuthController` verifies with (`config.hlsSigningSecret`, both
      // read from `HLS_SIGNING_SECRET` — one env var, one meaning).
      provide: MANIFEST_SIGNING_SECRET,
      useFactory: (config: AppConfig): string => {
        const secret = config.hlsSigningSecret;
        if (secret === undefined || secret === "") {
          throw new Error("HLS_SIGNING_SECRET is required to sign session manifest URLs (5.6.a).");
        }
        return secret;
      },
      inject: [APP_CONFIG],
    },
    {
      provide: CHECKPOINT_SECRET,
      useFactory: (): string => {
        const secret = process.env.CHECKPOINT_TOKEN_SECRET;
        if (secret === undefined || secret === "") {
          // Fail at boot, not at the first checkpoint. A missing signing key
          // discovered on the request path is a 500 for a viewer who did
          // nothing wrong, and — worse — it is the moment somebody reaches
          // for a default to make the error go away.
          throw new Error(
            "CHECKPOINT_TOKEN_SECRET is required. Checkpoint tokens are signed with it, and a default would be a key every reader of this repository holds.",
          );
        }
        return secret;
      },
    },
  ],
  // Exported so `CheckpointModule` (YT-0121) reads sessions through THIS
  // repository rather than constructing a second one over the same table.
  // Additive: exporting a provider changes nothing for existing consumers,
  // and two repositories over one table is how they drift.
  //
  // `CampaignViewAttributeLoader` is exported so `app.module.ts` can gather
  // it into `RESOURCE_ATTRIBUTE_LOADERS` for the app-wide `PdpGuard` (1.5.d).
  exports: [WATCH_SESSION_REPOSITORY, CampaignViewAttributeLoader, CHECKPOINT_SECRET],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class WatchModule {}
