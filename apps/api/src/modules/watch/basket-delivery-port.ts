import type { CampaignScoringRule } from "@yourtal/contracts/campaign";
import type { Region } from "@yourtal/contracts/region";
import type { DeliveredItem } from "@yourtal/contracts/reward/delivered-item";

/**
 * docs/16 AA1: what watch needs from the reward basket. Called after the
 * first grant and after every scored retry; the implementation is idempotent
 * and never throws, so it cannot undo or block points already paid. It answers
 * with the cash it paid this time (`cashMinor`) and what the member holds from the
 * campaign now (`items`), or null when it did nothing. `heldItems` reads the same list
 * without delivering, for a replayed completion.
 */
export interface BasketDeliveryPort {
  deliverSafely(request: {
    readonly userId: string;
    readonly region: Region;
    readonly campaignId: string;
    readonly scoringRule: CampaignScoringRule;
    readonly asked: number;
    readonly correct: number;
  }): Promise<{ readonly cashMinor: number; readonly items: readonly DeliveredItem[] } | null>;
  heldItems(userId: string, campaignId: string): Promise<readonly DeliveredItem[]>;
}

export const BASKET_DELIVERY = Symbol("BASKET_DELIVERY");
