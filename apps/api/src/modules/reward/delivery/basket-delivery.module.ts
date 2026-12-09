import { Module } from "@nestjs/common";
import { AvatarModule } from "../../avatar/avatar.module";
import { CampaignModule } from "../../campaign/campaign.module";
import { WalletModule } from "../../wallet/wallet.module";
import { rewardCashSimProvider, rewardHandoversProvider } from "../reward.tokens";
import { BasketDelivery } from "./basket-delivery.service";
import { LOYALTY_PARTNER_CREDIT, RecordOnlyLoyaltyCredit } from "./loyalty-partner-credit";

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
    { provide: LOYALTY_PARTNER_CREDIT, useClass: RecordOnlyLoyaltyCredit },
    BasketDelivery,
  ],
  exports: [BasketDelivery, rewardHandoversProvider],
})
// eslint-disable-next-line @typescript-eslint/no-extraneous-class -- NestJS module classes carry only decorator metadata, YT-0100
export class BasketDeliveryModule {}
