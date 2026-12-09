import type { WalletHoldingHandover } from "@yourtal/contracts/reward/holding-handover";
import type { HoldingKind } from "@yourtal/contracts/reward/reward-instrument";
import type { HoldingState, LoyaltyAccountView } from "@yourtal/contracts/reward/wallet-holdings";

export interface StoredHolding {
  readonly id: string;
  readonly kind: HoldingKind;
  readonly campaignId: string | null;
  readonly businessId: string;
  readonly title: string;
  readonly quantity: number;
  readonly state: HoldingState;
  readonly earnedAt: Date;
  readonly expiresAt: Date | null;
}

export interface StoredCashEntry {
  readonly currency: string;
  readonly amountMinor: number;
  readonly availableAt: Date;
}

/** The member's own rows only; the region wall applies underneath. */
export interface HoldingsRepository {
  listHoldings(userId: string, limit: number): Promise<StoredHolding[]>;
  listCashEntries(userId: string): Promise<StoredCashEntry[]>;
  /**
   * WP3: for each freebie, gift and prize the member holds, the ways the business allows and the
   * claim so far. A holding with no basket line or competition behind it reads as counter only.
   */
  listHandovers(userId: string): Promise<Map<string, WalletHoldingHandover>>;
  /** WP3-T7: the member's loyalty accounts (member number and scheme label), one per scheme. */
  listLoyaltyAccounts(userId: string): Promise<LoyaltyAccountView[]>;
}

export const HOLDINGS_REPOSITORY = Symbol("HOLDINGS_REPOSITORY");
