import { Module, forwardRef } from "@nestjs/common";
import { APP_CONFIG } from "../../config/app-config.module";
import type { AppConfig } from "../../config/app-config";
import { PAYMENT_PROVIDERS } from "../../shared/drivers/payment-providers.module";
import type { RegionPaymentProviders } from "../../shared/drivers/payment-providers.module";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { PAYMENT_EVENT_HANDLERS } from "../payments/payment-event-handlers";
import type { PaymentEventHandlers } from "../payments/payment-event-handlers";
import { PaymentsModule } from "../payments/payments.module";
import { BusinessModule } from "../business/business.module";
import { CAMPAIGN_DB, CampaignModule } from "../campaign/campaign.module";
import { IdentityModule } from "../identity/identity.module";
import { CAMPAIGN_DRAFT_REPOSITORY } from "../studio/persistence/campaign-draft.repository";
import { DrizzleCampaignDraftRepository } from "../studio/persistence/drizzle-campaign-draft.repository";
import { WalletModule } from "../wallet/wallet.module";
import { AvatarModule } from "../avatar/avatar.module";
import { BasketController } from "./basket.controller";
import { BASKET_REPOSITORY } from "./persistence/basket.repository";
import { DrizzleBasketRepository } from "./persistence/drizzle-basket.repository";
import { DrizzleHoldingsRepository } from "./persistence/drizzle-holdings.repository";
import { HOLDINGS_REPOSITORY } from "./persistence/holdings.repository";
import {
  REWARD_CASH_SETTINGS,
  type RewardCashSettings,
  rewardCashSettingsProvider,
  rewardCashSimProvider,
  rewardHandoversProvider,
  PARTNER_OUTLETS,
  partnerOutletsProvider,
  tradeSwapProvider,
} from "./reward.tokens";
import { WalletHoldingsController } from "./wallet-holdings.controller";
import { EarningCheckModule } from "../auth/earning-check/earning-check.module";
import { CashPoolController } from "./cash/cash-pool.controller";
import { CashPayoutRunner } from "./cash/cash-payout-runner";
import { CashPoolService } from "./cash/cash-pool.service";
import {
  MEMBER_PAYOUT_ACCOUNTS,
  MemberPayoutAccountService,
} from "./cash/member-payout-account.service";
import { CASH_RAIL, SimulatedCashRail } from "./cash/simulated-cash-rail";
import { WalletCashService } from "./cash/wallet-cash.service";
import { OutletSettlementService } from "./outlets/outlet-settlements";
import { OutletSpends } from "./outlets/outlet-spends";
import { StudioOutletSettlementsController } from "./outlets/studio-outlet-settlements.controller";
import { StaffOutletSettlementsController } from "../staff/outlet-settlements/staff-outlet-settlements.controller";
import { WalletTermsController } from "./terms/wallet-terms.controller";
import { WalletTermsService } from "./terms/wallet-terms.service";
import { walletTermsSettingsProvider } from "./terms/wallet-terms.tokens";
import { TradeService } from "./trades/trade.service";
import { PrizeVaultService } from "./vault/prize-vault.service";
import { WalletActivityService } from "./vault/wallet-activity.service";
import { WALLET_OUTLET_SPENDS, WalletCompleteController } from "./wallet-complete.controller";
import { handoverProviders } from "./handover/handover.providers";
import { StudioOutletsController } from "./outlets/studio-outlets.controller";
import { StudioHandoversController } from "./handover/studio-handovers.controller";
import { WalletHandoversController } from "./handover/wallet-handovers.controller";

/**
 * docs/16 X: the reward basket (Studio) and the all-holdings wallet read.
 * Owns the `reward` schema; reads points and vouchers through the wallet's
 * own ledger and voucher clients. Cash is simulated and off unless
 * `REWARD_CASH_SIM_ENABLED` (refused in production). Cash-out settles as a book entry, or
 * through the payout-accounts driver to the member's own account under
 * `REWARD_CASH_OUT_RAIL=payout` (WP1-T5/T6, paysim on staging, refused in production).
 */
@Module({
  imports: [
    CampaignModule,
    IdentityModule,
    forwardRef(() => BusinessModule),
    WalletModule,
    // WP3-T5: a claim reads the member's avatar (the only thing a business is told).
    AvatarModule,
    EarningCheckModule,
    // WP1-T5/T6: the member's payout account and the cash-out payout ride the payments boundary.
    PaymentsModule,
  ],
  controllers: [
    BasketController,
    WalletHoldingsController,
    CashPoolController,
    WalletCompleteController,
    WalletTermsController,
    WalletHandoversController,
    StudioHandoversController,
    StudioOutletsController,
    StudioOutletSettlementsController,
    StaffOutletSettlementsController,
  ],
  providers: [
    rewardCashSimProvider,
    rewardHandoversProvider,
    partnerOutletsProvider,
    tradeSwapProvider,
    ...handoverProviders,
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
    // docs/16 AA: the only cash rail is the simulated one; every service below needs the flag on.
    { provide: CASH_RAIL, useClass: SimulatedCashRail },
    {
      provide: MEMBER_PAYOUT_ACCOUNTS,
      useFactory: (
        providers: RegionPaymentProviders,
        db: AppDb,
        handlers: PaymentEventHandlers,
        config: AppConfig,
        settings: RewardCashSettings,
      ) => {
        const service = new MemberPayoutAccountService(
          providers,
          db,
          config.webOrigin,
          settings.cashOutRail === "payout" ? "payout" : "book",
        );
        service.registerHandlers(handlers);
        return service;
      },
      inject: [
        PAYMENT_PROVIDERS,
        CAMPAIGN_DB,
        PAYMENT_EVENT_HANDLERS,
        APP_CONFIG,
        REWARD_CASH_SETTINGS,
      ],
    },
    CashPayoutRunner,
    CashPoolService,
    OutletSettlementService,
    WalletCashService,
    TradeService,
    PrizeVaultService,
    WalletActivityService,
    {
      provide: WALLET_OUTLET_SPENDS,
      useFactory: (db: AppDb, terms: WalletTermsService, partnerOutlets: boolean) =>
        new OutletSpends(db, terms, partnerOutlets),
      inject: [CAMPAIGN_DB, WalletTermsService, PARTNER_OUTLETS],
    },
  ],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class RewardModule {}
