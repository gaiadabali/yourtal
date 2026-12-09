import type { Currency } from "@yourtal/contracts/money/currency";
import type { Region } from "@yourtal/contracts/region";
import type { HandoverMethod } from "@yourtal/contracts/reward/handover-method";
import type { BasketLineKind } from "@yourtal/contracts/reward/reward-instrument";

export interface StoredCashPool {
  readonly currency: Currency;
  readonly depositMinor: number;
  readonly perViewerMinor: number;
  readonly thresholdCorrect: number | null;
  readonly paidMinor: number;
  readonly refundedMinor: number;
}

export interface StoredBasketLine {
  readonly lineNo: number;
  readonly kind: BasketLineKind;
  readonly title: string;
  readonly unitsPerViewer: number;
  readonly thresholdCorrect: number | null;
  readonly maxUnits: number | null;
  readonly issuedUnits: number;
  readonly listingId: string | null;
  readonly competitionId: string | null;
  readonly validDays: number | null;
  readonly handoverMethods: readonly HandoverMethod[];
  readonly pointsLabel: string | null;
}

export interface StoredBasket {
  readonly campaignId: string;
  readonly region: Region;
  /** Null when the basket holds no cash. */
  readonly cash: StoredCashPool | null;
  readonly lines: readonly StoredBasketLine[];
}

export interface BasketReplacement {
  readonly campaignId: string;
  readonly region: Region;
  readonly cash: Omit<StoredCashPool, "paidMinor" | "refundedMinor"> | null;
  readonly lines: readonly Omit<StoredBasketLine, "issuedUnits">[];
}

/** The competition a basket line wants to enter, as the save-time check needs it. */
export interface LinkedCompetition {
  readonly id: string;
  readonly businessId: string;
  readonly region: Region;
  readonly state: "open" | "drawn" | "cancelled";
  readonly closesAt: Date;
}

export interface BasketRepository {
  /** The named competitions that exist, whoever owns them (the caller checks the owner). */
  competitionsByIds(ids: readonly string[]): Promise<readonly LinkedCompetition[]>;
  find(campaignId: string): Promise<StoredBasket | null>;
  /**
   * Replaces the cash terms and every line in one transaction, only while the campaign is
   * still a draft: its row is locked and its state read in that same transaction, so a submit
   * cannot slip in between the check and the write. Paid and issued counters are kept.
   * Once the deposit is paid the cash terms are fixed (`deposit_paid`); lines may still change.
   */
  replace(input: BasketReplacement): Promise<StoredBasket | "campaign_not_draft" | "deposit_paid">;
}

export const BASKET_REPOSITORY = Symbol("BASKET_REPOSITORY");
