import {
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  Body,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  claimHoldingSchema,
  type HoldingClaimView,
  type HoldingPickupCode,
} from "@yourtal/contracts/reward/holding-handover";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { personOf } from "../../avatar/avatar.controller";
import { REWARD_HANDOVERS } from "../reward.tokens";
import { handoverRefusal, unwrapHandover } from "./handover-http";
import { HOLDING_CLAIMS, HOLDING_PICKUPS } from "./handover.providers";
import type { HoldingClaims } from "./holding-claims";
import type { HoldingPickups } from "./holding-pickups";

class ClaimHoldingDto extends createZodDto(claimHoldingSchema) {}

const UUID = new ParseUUIDPipe({ version: "4", errorHttpStatusCode: 404 });

/**
 * WP3-T4/T5: using a freebie, instant gift or prize: a counter code, or a post or email claim
 * the business fulfils. Always the caller's own holding; the avatar is the only thing a business
 * is ever told. All three answer 409 `feature_off` until REWARD_HANDOVERS is on.
 */
@Controller("api/wallet/holdings/:holdingId")
export class WalletHandoversController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    @Inject(HOLDING_PICKUPS) private readonly pickups: HoldingPickups,
    @Inject(HOLDING_CLAIMS) private readonly claims: HoldingClaims,
    @Inject(REWARD_HANDOVERS) private readonly enabled: boolean,
  ) {}

  @NotValueMoving(
    "Makes a short-lived code for an item the member already holds; asking again cancels the old code, and nothing is spent until the counter captures it.",
  )
  @RateLimit({ routeId: "wallet.holding.pickup", identity: { max: 10, windowSeconds: 60 } })
  @Authorize({ kind: "wallet", action: "request_pickup" })
  @Post("pickup")
  async pickup(
    @Req() request: FastifyRequest,
    @Param("holdingId", UUID) holdingId: string,
  ): Promise<HoldingPickupCode> {
    this.requireOn();
    const principal = await this.principals.resolve(request);
    return unwrapHandover(await this.pickups.issue(principal.id, holdingId));
  }

  @NotValueMoving(
    "One claim per item: a second one is refused (already_claimed), so a retry changes nothing.",
  )
  @RateLimit({ routeId: "wallet.holding.claim", identity: { max: 20, windowSeconds: 60 } })
  @Authorize({ kind: "wallet", action: "claim_holding" })
  @Post("claim")
  async claim(
    @Req() request: FastifyRequest,
    @Param("holdingId", UUID) holdingId: string,
    @Body() body: ClaimHoldingDto,
  ): Promise<HoldingClaimView> {
    this.requireOn();
    const person = personOf(await this.principals.resolve(request));
    return unwrapHandover(await this.claims.claim(person, holdingId, body.method));
  }

  @NotValueMoving("Confirming receipt is a one-way step; a repeat answers the same claim.")
  @RateLimit({ routeId: "wallet.holding.received", identity: { max: 20, windowSeconds: 60 } })
  @Authorize({ kind: "wallet", action: "claim_holding" })
  @HttpCode(200)
  @Post("received")
  async received(
    @Req() request: FastifyRequest,
    @Param("holdingId", UUID) holdingId: string,
  ): Promise<HoldingClaimView> {
    this.requireOn();
    const principal = await this.principals.resolve(request);
    return unwrapHandover(await this.claims.received(principal.id, holdingId));
  }

  private requireOn(): void {
    if (!this.enabled) throw handoverRefusal("feature_off");
  }
}
