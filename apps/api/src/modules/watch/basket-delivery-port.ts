import type { CampaignScoringRule } from "@yourtal/contracts/campaign";
import type { Region } from "@yourtal/contracts/region";

/**
 * docs/16 AA1: what watch needs from the reward basket. Called after the
 * first grant and after every scored retry; the implementation is idempotent
 * and never throws, so it cannot undo or block points already paid. It answers
 * with the cash it paid this time (`cashMinor`), or null when it did nothing.
 */
export interface BasketDeliveryPort {
  deliverSafely(request: {
    readonly userId: string;
    readonly region: Region;
    readonly campaignId: string;
    readonly scoringRule: CampaignScoringRule;
    readonly asked: number;
    readonly correct: number;
  }): Promise<{ readonly cashMinor: number } | null>;
}

export const BASKET_DELIVERY = Symbol("BASKET_DELIVERY");
