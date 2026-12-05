import { Module, forwardRef } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { BusinessModule } from "../business/business.module";
import { CAMPAIGN_DB, CampaignModule } from "../campaign/campaign.module";
import { IdentityModule } from "../identity/identity.module";
import { CAMPAIGN_DRAFT_REPOSITORY } from "../studio/persistence/campaign-draft.repository";
import { DrizzleCampaignDraftRepository } from "../studio/persistence/drizzle-campaign-draft.repository";
import { WalletModule } from "../wallet/wallet.module";
import { BasketController } from "./basket.controller";
import { CASH_PAYOUT, NotWiredCashPayout } from "./cash-payout";
import { BASKET_REPOSITORY } from "./persistence/basket.repository";
import { DrizzleBasketRepository } from "./persistence/drizzle-basket.repository";
import { DrizzleHoldingsRepository } from "./persistence/drizzle-holdings.repository";
import { HOLDINGS_REPOSITORY } from "./persistence/holdings.repository";
import { REWARD_CASH_SIM_ENABLED } from "./reward.tokens";
import { WalletHoldingsController } from "./wallet-holdings.controller";

/**
 * docs/16 X: the reward basket (Studio) and the all-holdings wallet read.
 * Owns the `reward` schema; reads points and vouchers through the wallet's
 * own ledger and voucher clients. Cash is simulated and off unless
 * `REWARD_CASH_SIM_ENABLED` (refused in production); cash-out is not wired.
 */
@Module({
  imports: [CampaignModule, IdentityModule, forwardRef(() => BusinessModule), WalletModule],
  controllers: [BasketController, WalletHoldingsController],
  providers: [
    {
      provide: REWARD_CASH_SIM_ENABLED,
      useFactory: (config: AppConfig): boolean =>
        config.appEnv !== "production" && config.rewardCashSim?.enabled === true,
      inject: [APP_CONFIG],
    },
    {
      provide: CAMPAIGN_DRAFT_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleCampaignDraftRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: BASKET_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleBasketRepository(db),
      inject: [CAMPAIGN_DB],
    },
    {
      provide: HOLDINGS_REPOSITORY,
      useFactory: (db: AppDb) => new DrizzleHoldingsRepository(db),
      inject: [CAMPAIGN_DB],
    },
    { provide: CASH_PAYOUT, useClass: NotWiredCashPayout },
  ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class RewardModule {}
