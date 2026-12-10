import { Body, Controller, HttpCode, Inject, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import type { Principal } from "@yourtal/authz/principal";
import {
  counterPickupSchema,
  type CounterPickupResult,
} from "@yourtal/contracts/reward/holding-handover";
import { PublicRoute } from "../../../shared/authz/authorize.decorator";
import { Idempotent, NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { handoverRefusal, unwrapHandover } from "../../reward/handover/handover-http";
import type { HoldingPickups } from "../../reward/handover/holding-pickups";
import { REWARD_HANDOVERS } from "../../reward/reward.tokens";
import { DeviceAuthorize, deviceIdOf } from "../device-authorize";
import { COUNTER_CAPTURE_RETENTION_MS } from "../retention";

class CounterPickupDto extends createZodDto(counterPickupSchema) {}

export const COUNTER_PICKUPS = Symbol("COUNTER_PICKUPS");

function businessOf(principal: Principal): string {
  const businessId = principal.attr["deviceBusinessId"];
  if (typeof businessId !== "string")
    throw new Error("store_device principal is missing its business");
  return businessId;
}

const resourceFor = (p: Principal) => ({
  kind: "redemption" as const,
  id: `redemption-${businessOf(p)}`,
  attr: { businessId: businessOf(p), locationId: p.attr["deviceLocationId"] },
});

/**
 * WP3-T4: a business's counter takes a member's pickup code for a freebie, gift or prize, the
 * same way it takes a voucher or an outlet spend (paired device only, the redemption policy,
 * per-device idempotency). The device's business must own the item; a code of another business
 * answers exactly like an unknown one. The counter is told the item and the avatar's name only.
 */
@Controller("api/counter/pickups")
export class CounterPickupController {
  constructor(
    private readonly authorize: DeviceAuthorize,
    @Inject(COUNTER_PICKUPS) private readonly pickups: HoldingPickups,
    @Inject(REWARD_HANDOVERS) private readonly enabled: boolean,
  ) {}

  @NotValueMoving("a lookup is a read-only preview; nothing changes until capture")
  @RateLimit({ routeId: "counter.pickup.lookup", ip: { max: 120, windowSeconds: 60 } })
  @PublicRoute("device-credential authenticated; the PDP check runs explicitly below")
  @HttpCode(200)
  @Post("lookup")
  async lookup(
    @Body() body: CounterPickupDto,
    @Req() request: FastifyRequest,
  ): Promise<CounterPickupResult> {
    const principal = await this.authorize.requireDevice(request, resourceFor, "lookup");
    this.requireOn();
    return unwrapHandover(await this.pickups.lookup(businessOf(principal), body.code));
  }

  @Idempotent({ retentionMs: COUNTER_CAPTURE_RETENTION_MS, scopeBy: "device" })
  @RateLimit({ routeId: "counter.pickup.capture", ip: { max: 60, windowSeconds: 60 } })
  @PublicRoute("device-credential authenticated; the PDP check runs explicitly below")
  @HttpCode(200)
  @Post("capture")
  async capture(
    @Body() body: CounterPickupDto,
    @Req() request: FastifyRequest,
  ): Promise<CounterPickupResult> {
    const principal = await this.authorize.requireDevice(request, resourceFor, "capture");
    this.requireOn();
    return unwrapHandover(
      await this.pickups.capture(businessOf(principal), deviceIdOf(principal), body.code),
    );
  }

  private requireOn(): void {
    if (!this.enabled) throw handoverRefusal("feature_off");
  }
}
