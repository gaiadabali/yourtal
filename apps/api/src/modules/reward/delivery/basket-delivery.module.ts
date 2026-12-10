import { Module } from "@nestjs/common";
import { APP_CONFIG } from "../../../config/app-config.module";
import type { AppConfig } from "../../../config/app-config";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import { AvatarModule } from "../../avatar/avatar.module";
import { CAMPAIGN_DB, CampaignModule } from "../../campaign/campaign.module";
import { WalletModule } from "../../wallet/wallet.module";
import { rewardCashSimProvider, rewardHandoversProvider } from "../reward.tokens";
import { BasketDelivery } from "./basket-delivery.service";
import {
  LOYALTY_PARTNER_CREDIT,
  RecordOnlyLoyaltyCredit,
  SimulatedPartnerLedger,
  type LoyaltyPartnerCredit,
} from "./loyalty-partner-credit";

/**
 * docs/16 AA1: basket delivery on its own, so the watch module can use it
 * without importing the whole reward module (and the Studio and wallet
 * controllers with it).
 */
@Module({
  imports: [AvatarModule, CampaignModule, WalletModule],
  providers: [
    rewardCashSimProvider,
    rewardHandoversProvider,
    {
      provide: LOYALTY_PARTNER_CREDIT,
      // `record_only` unless asked for; boot already refuses `simulated` in production, and this
      // checks again so a hand-built config cannot reach the demo ledger there.
      useFactory: (config: AppConfig, db: AppDb): LoyaltyPartnerCredit =>
        config.appEnv !== "production" && config.loyaltyPartner?.driver === "simulated"
          ? new SimulatedPartnerLedger(db)
          : new RecordOnlyLoyaltyCredit(),
      inject: [APP_CONFIG, CAMPAIGN_DB],
    },
    BasketDelivery,
  ],
  exports: [BasketDelivery, rewardHandoversProvider],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class BasketDeliveryModule {}
