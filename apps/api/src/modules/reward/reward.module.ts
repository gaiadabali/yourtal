import { Module, forwardRef } from "@nestjs/common";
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
import { rewardCashSettingsProvider, rewardCashSimProvider } from "./reward.tokens";
import { WalletHoldingsController } from "./wallet-holdings.controller";
import { EarningCheckModule } from "../auth/earning-check/earning-check.module";
import { CashPoolController } from "./cash/cash-pool.controller";
import { CashPoolService } from "./cash/cash-pool.service";
import { CASH_RAIL, SimulatedCashRail } from "./cash/simulated-cash-rail";
import { WalletCashService } from "./cash/wallet-cash.service";
import { OutletSpends } from "./outlets/outlet-spends";
import { WalletTermsController } from "./terms/wallet-terms.controller";
import { WalletTermsService } from "./terms/wallet-terms.service";
import { walletTermsSettingsProvider } from "./terms/wallet-terms.tokens";
import { TradeService } from "./trades/trade.service";
import { PrizeVaultService } from "./vault/prize-vault.service";
import { WalletActivityService } from "./vault/wallet-activity.service";
import { WALLET_OUTLET_SPENDS, WalletCompleteController } from "./wallet-complete.controller";

/**
 * docs/16 X: the reward basket (Studio) and the all-holdings wallet read.
 * Owns the `reward` schema; reads points and vouchers through the wallet's
 * own ledger and voucher clients. Cash is simulated and off unless
 * `REWARD_CASH_SIM_ENABLED` (refused in production); cash-out is not wired.
 */
@Module({
  imports: [
    CampaignModule,
    IdentityModule,
    forwardRef(() => BusinessModule),
    WalletModule,
    EarningCheckModule,
  ],
  controllers: [
    BasketController,
    WalletHoldingsController,
    CashPoolController,
    WalletCompleteController,
    WalletTermsController,
  ],
  providers: [
    rewardCashSimProvider,
    rewardCashSettingsProvider,
    walletTermsSettingsProvider,
    WalletTermsService,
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
    // docs/16 AA: the only cash rail is the simulated one; every service below needs the flag on.
    { provide: CASH_RAIL, useClass: SimulatedCashRail },
    CashPoolService,
    WalletCashService,
    TradeService,
    PrizeVaultService,
    WalletActivityService,
    {
      provide: WALLET_OUTLET_SPENDS,
      useFactory: (db: AppDb, terms: WalletTermsService) => new OutletSpends(db, terms),
      inject: [CAMPAIGN_DB, WalletTermsService],
    },
  ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class RewardModule {}
