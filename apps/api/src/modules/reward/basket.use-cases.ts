import { err, ok, type Result } from "neverthrow";
import type { Currency } from "@yourtal/contracts/money/currency";
import type { Region } from "@yourtal/contracts/region";
import {
  basketCurrencyFor,
  cashRefundableMinor,
  rewardBasketSchema,
  type RewardBasket,
  type SetRewardBasket,
} from "@yourtal/contracts/reward/reward-basket";
import type { CampaignDraftRepository } from "../studio/persistence/campaign-draft.repository";
import type { BasketRepository, StoredBasket } from "./persistence/basket.repository";

export type BasketError =
  | { readonly code: "campaign_not_found" }
  | { readonly code: "campaign_not_draft" }
  | { readonly code: "cash_sim_disabled" }
  | { readonly code: "deposit_paid" }
  | { readonly code: "competition_not_found"; readonly lineNo: number }
  | { readonly code: "competition_not_open"; readonly lineNo: number }
  | { readonly code: "cash_currency_mismatch"; readonly expected: Currency };

export interface BasketDeps {
  readonly drafts: CampaignDraftRepository;
  readonly baskets: BasketRepository;
  /** docs/16 X5: off, the basket shows and accepts no cash at all. */
  readonly cashSimEnabled: boolean;
  /** WP3: whether Studio shows the handover pickers. Methods are stored whatever this says. */
  readonly handoversAvailable?: boolean;
}

export interface BasketTarget {
  readonly businessId: string;
  readonly campaignId: string;
}

/** The stored basket as the API answers it; an unset basket is an empty one. */
export function toBasketView(
  campaignId: string,
  region: Region,
  stored: StoredBasket | null,
  cashSimEnabled: boolean,
  handoversAvailable = false,
): RewardBasket {
  const pool = cashSimEnabled ? (stored?.cash ?? null) : null;
  return rewardBasketSchema.parse({
    campaignId,
    region,
    cashAvailable: cashSimEnabled,
    handoversAvailable,
    cash:
      pool === null
        ? null
        : { ...pool, refundableMinor: cashRefundableMinor(pool), simulated: true },
    lines: stored?.lines ?? [],
  });
}

export async function getBasket(
  deps: BasketDeps,
  target: BasketTarget,
): Promise<Result<RewardBasket, BasketError>> {
  const draft = await deps.drafts.findById(target.businessId, target.campaignId);
  if (draft === null) return err({ code: "campaign_not_found" });
  const stored = await deps.baskets.find(target.campaignId);
  return ok(
    toBasketView(
      target.campaignId,
      draft.region,
      stored,
      deps.cashSimEnabled,
      deps.handoversAvailable,
    ),
  );
}

/**
 * A full replacement while the campaign is a draft: once submitted, viewers
 * are shown its terms, so the basket is fixed with them. Cash only when the
 * simulation runs, and only in the region's own currency (F2).
 */
export async function setBasket(
  deps: BasketDeps,
  target: BasketTarget,
  body: SetRewardBasket,
): Promise<Result<RewardBasket, BasketError>> {
  const draft = await deps.drafts.findById(target.businessId, target.campaignId);
  if (draft === null) return err({ code: "campaign_not_found" });
  if (draft.lifecycleState !== "draft") return err({ code: "campaign_not_draft" });
  if (body.cash !== null) {
    if (!deps.cashSimEnabled) return err({ code: "cash_sim_disabled" });
    const expected = basketCurrencyFor(draft.region);
    if (body.cash.currency !== expected) return err({ code: "cash_currency_mismatch", expected });
  }
  const competitionError = await checkCompetitionLines(deps, target.businessId, draft.region, body);
  if (competitionError !== null) return err(competitionError);
  const stored = await deps.baskets.replace({
    campaignId: target.campaignId,
    region: draft.region,
    cash: body.cash,
    lines: body.lines,
  });
  // Submitted between the read above and the locked write: refused, nothing written.
  if (stored === "campaign_not_draft") return err({ code: "campaign_not_draft" });
  if (stored === "deposit_paid") return err({ code: "deposit_paid" });
  return ok(
    toBasketView(
      target.campaignId,
      draft.region,
      stored,
      deps.cashSimEnabled,
      deps.handoversAvailable,
    ),
  );
}

/**
 * WP5: a competition-entry line must name an open competition of this business in this
 * campaign's region. Another business's competition is "not found", the same answer as a
 * missing one, so ids cannot be probed. The line's own shape is checked by the contract.
 */
async function checkCompetitionLines(
  deps: BasketDeps,
  businessId: string,
  region: Region,
  body: SetRewardBasket,
): Promise<BasketError | null> {
  const wanted = body.lines.filter((line) => line.competitionId !== null);
  if (wanted.length === 0) return null;
  const found = await deps.baskets.competitionsByIds(
    wanted.flatMap((line) => (line.competitionId === null ? [] : [line.competitionId])),
  );
  const now = Date.now();
  for (const line of wanted) {
    const competition = found.find((c) => c.id === line.competitionId);
    if (competition?.businessId !== businessId || competition.region !== region) {
      return { code: "competition_not_found", lineNo: line.lineNo };
    }
    if (competition.state !== "open" || competition.closesAt.getTime() <= now) {
      return { code: "competition_not_open", lineNo: line.lineNo };
    }
  }
  return null;
}
