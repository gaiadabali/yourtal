import type { HoldingKind } from "@yourtal/contracts/reward/reward-instrument";
import type { HoldingState } from "@yourtal/contracts/reward/wallet-holdings";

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
}

export const HOLDINGS_REPOSITORY = Symbol("HOLDINGS_REPOSITORY");
