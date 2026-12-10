import {
  Body,
  ConflictException,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Put,
} from "@nestjs/common";
import type { HttpException } from "@nestjs/common";
import { createZodDto } from "nestjs-zod";
import type { RewardBasket } from "@yourtal/contracts/reward/reward-basket";
import { setRewardBasketSchema } from "@yourtal/contracts/reward/reward-basket";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { CAMPAIGN_DRAFT_REPOSITORY } from "../studio/persistence/campaign-draft.repository";
import type { CampaignDraftRepository } from "../studio/persistence/campaign-draft.repository";
import { BASKET_REPOSITORY, type BasketRepository } from "./persistence/basket.repository";
import { getBasket, setBasket, type BasketDeps, type BasketError } from "./basket.use-cases";
import { REWARD_CASH_SIM_ENABLED, REWARD_HANDOVERS } from "./reward.tokens";

class SetRewardBasketDto extends createZodDto(setRewardBasketSchema) {}

/** docs/16 X2: a campaign's reward basket, beside its points terms (`.../reward`). */
@Controller("api/:tenantId/studio/campaigns/:campaignId/basket")
export class BasketController {
  private readonly deps: BasketDeps;

  constructor(
    @Inject(CAMPAIGN_DRAFT_REPOSITORY) drafts: CampaignDraftRepository,
    @Inject(BASKET_REPOSITORY) baskets: BasketRepository,
    @Inject(REWARD_CASH_SIM_ENABLED) cashSimEnabled: boolean,
    @Inject(REWARD_HANDOVERS) handoversAvailable: boolean,
  ) {
    this.deps = { drafts, baskets, cashSimEnabled, handoversAvailable };
  }

  @Authorize({ kind: "campaign", action: "view", idFrom: (request) => campaignIdOf(request) })
  @Get()
  async get(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
  ): Promise<RewardBasket> {
    const result = await getBasket(this.deps, { businessId: tenantId, campaignId });
    if (result.isErr()) throw toHttp(result.error);
    return result.value;
  }

  // A full replacement: the same basket sent twice ends at the same rows,
  // and the simulated cash pool moves no money.
  @NotValueMoving("A full PUT of the same basket ends at the same rows; cash here is simulated.")
  @Authorize({ kind: "campaign", action: "edit", idFrom: (request) => campaignIdOf(request) })
  @Put()
  async set(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
    @Body() body: SetRewardBasketDto,
  ): Promise<RewardBasket> {
    const result = await setBasket(this.deps, { businessId: tenantId, campaignId }, body);
    if (result.isErr()) throw toHttp(result.error);
    return result.value;
  }
}

export function toHttp(error: BasketError): HttpException {
  switch (error.code) {
    case "campaign_not_found":
      return new NotFoundException({ code: error.code, message: "No such campaign." });
    case "campaign_not_draft":
      return new ConflictException({
        code: error.code,
        message: "The basket is fixed once the campaign leaves draft.",
      });
    case "cash_sim_disabled":
      return new ConflictException({
        code: error.code,
        message: "Cash rewards are not available here.",
      });
    case "deposit_paid":
      return new ConflictException({
        code: error.code,
        message: "The deposit is paid, so the cash terms are fixed.",
      });
    case "competition_not_found":
      return new NotFoundException({
        code: error.code,
        message: `Line ${String(error.lineNo)} names a competition that is not yours.`,
      });
    case "competition_not_open":
      return new ConflictException({
        code: error.code,
        message: `Line ${String(error.lineNo)} names a competition that is no longer open.`,
      });
    case "cash_currency_mismatch":
      return new ConflictException({
        code: error.code,
        message: `Cash must be in ${error.expected}, the campaign region's currency.`,
      });
  }
}

export function campaignIdOf(request: { params: unknown }): string {
  const params = request.params;
  if (typeof params !== "object" || params === null) return "";
  const value: unknown = Reflect.get(params, "campaignId");
  return typeof value === "string" ? value : "";
}
