import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  Req,
} from "@nestjs/common";
import type { HttpException } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { reachableAudiences } from "@yourtal/contracts/audience/audience";
import type { Audience } from "@yourtal/contracts/audience/audience";
import {
  isWellFormedCode,
  type RedeemRefusal,
  type RedeemResult,
} from "@yourtal/contracts/participation";
import { redeemCodeSchema } from "@yourtal/contracts/profile/api";
import { ageBandFrom, ageYearsFrom } from "@yourtal/jurisdiction/age";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { Idempotent } from "../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../shared/rate-limit/rate-limit.decorator";
import { PrincipalService } from "../../shared/authz/principal.service";
import type { PrincipalResolver } from "../../shared/authz/principal-resolver";
import { CAMPAIGN_REPOSITORY } from "../campaign/persistence/campaign.repository";
import type { CampaignRepository } from "../campaign/persistence/campaign.repository";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import {
  PARTICIPATION_REPOSITORY,
  type ParticipationRepository,
  type Redemption,
} from "./persistence/participation.repository";
import { hashCode, PARTICIPATION_CODE_KEY } from "./participation-codes";

const RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * `POST /api/participation/redeem` (owner 2026-12-07): a signed-in member
 * enters a code from print, mail, a text, an event, a sampling stand, TV or
 * radio. A good code is `verified`; opening the campaign then starts a watch
 * session that carries the channel, and the same end quiz, uplift and reward
 * apply as online. Rate limited per member, and an unknown code and another
 * region's code answer alike, so codes cannot be probed.
 */
@Controller("api/participation")
export class RedeemController {
  constructor(
    @Inject(PrincipalService) private readonly principals: PrincipalResolver,
    @Inject(USER_PROFILE_REPOSITORY) private readonly accounts: UserProfileRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(PARTICIPATION_REPOSITORY) private readonly codes: ParticipationRepository,
    @Inject(PARTICIPATION_CODE_KEY) private readonly key: Buffer,
  ) {}

  @Authorize({ kind: "campaign_view", action: "earn" })
  @Idempotent({ retentionMs: RETENTION_MS })
  @RateLimit({ routeId: "participation.redeem", identity: { max: 20, windowSeconds: 600 } })
  @Post("redeem")
  @HttpCode(HttpStatus.OK)
  async redeem(@Req() request: FastifyRequest, @Body() body: unknown): Promise<RedeemResult> {
    const parsed = redeemCodeSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("A code is required.");
    if (!isWellFormedCode(parsed.data.code)) throw refusal("invalid_code");

    const userId = (await this.principals.resolve(request)).id;
    const account = await this.accounts.findByUserId(userId);
    if (account === null) throw new ForbiddenException("No account profile found.");

    const code = await this.codes.findCode(hashCode(this.key, parsed.data.code));
    if (code === null || code.voided || code.region !== account.region) {
      throw refusal("invalid_code");
    }
    const ageBand = ageBandFrom(ageYearsFrom(account.dateOfBirth, new Date()));
    if (!reachableAudiences(ageBand).includes(code.audience as Audience)) {
      throw refusal("not_for_teens");
    }
    const prior = await this.codes.redemptionFor(code.codeId, userId);
    if (prior !== null) {
      if (prior.state === "verified") return view(prior);
      throw refusal("already_redeemed");
    }
    if (!(await this.campaigns.isLive(code.campaignId))) throw refusal("campaign_not_running");
    const redeemed = await this.codes.redeem({ code, userId });
    if (redeemed === null) throw refusal("code_used");
    return view(redeemed);
  }
}

function view(redemption: Redemption): RedeemResult {
  return {
    redemptionId: redemption.id,
    campaignId: redemption.campaignId,
    channel: redemption.channel,
    state: redemption.state,
    sessionId: redemption.sessionId,
  };
}

const MESSAGES: Record<RedeemRefusal, string> = {
  invalid_code: "That code does not match a campaign here.",
  code_used: "That code has already been used.",
  already_redeemed: "You have already taken part with this code.",
  campaign_not_running: "This campaign is not running right now.",
  wrong_region: "That code does not match a campaign here.",
  not_for_teens: "This campaign is not open to teen accounts.",
};

function refusal(code: RedeemRefusal): HttpException {
  const body = { code, message: MESSAGES[code] };
  switch (code) {
    case "invalid_code":
    case "wrong_region":
      return new NotFoundException(body);
    case "not_for_teens":
      return new ForbiddenException(body);
    default:
      return new ConflictException(body);
  }
}
