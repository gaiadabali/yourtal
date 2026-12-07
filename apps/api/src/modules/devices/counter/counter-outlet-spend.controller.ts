import {
  Body,
  ConflictException,
  Controller,
  GoneException,
  HttpCode,
  Inject,
  NotFoundException,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import type { Principal } from "@yourtal/authz/principal";
import {
  counterOutletSpendSchema,
  type CounterOutletSpendResult,
} from "@yourtal/contracts/reward/partner-outlet";
import { PublicRoute } from "../../../shared/authz/authorize.decorator";
import { Idempotent, NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import type { OutletSpendError, OutletSpends } from "../../reward/outlets/outlet-spends";
import { DeviceAuthorize, deviceIdOf } from "../device-authorize";
import { COUNTER_CAPTURE_RETENTION_MS } from "../retention";

class CounterOutletSpendDto extends createZodDto(counterOutletSpendSchema) {}

export const COUNTER_OUTLET_SPENDS = Symbol("COUNTER_OUTLET_SPENDS");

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
 * docs/16 AA4: a partner outlet's counter takes a member's cash spend, the
 * same way it takes a voucher (paired device only, the redemption policy,
 * per-device idempotency). The device's business must own the outlet.
 */
@Controller("api/counter/outlet-spends")
export class CounterOutletSpendController {
  constructor(
    private readonly authorize: DeviceAuthorize,
    @Inject(COUNTER_OUTLET_SPENDS) private readonly spends: OutletSpends,
  ) {}

  @NotValueMoving("a lookup is a read-only preview; nothing moves until capture")
  @RateLimit({ routeId: "counter.outlet-spend.lookup", ip: { max: 120, windowSeconds: 60 } })
  @PublicRoute("device-credential authenticated; the PDP check runs explicitly below")
  @HttpCode(200)
  @Post("lookup")
  async lookup(@Body() body: CounterOutletSpendDto, @Req() request: FastifyRequest) {
    const principal = await this.authorize.requireDevice(request, resourceFor, "lookup");
    return unwrap(await this.spends.lookup(businessOf(principal), body.code));
  }

  @Idempotent({ retentionMs: COUNTER_CAPTURE_RETENTION_MS, scopeBy: "device" })
  @RateLimit({ routeId: "counter.outlet-spend.capture", ip: { max: 60, windowSeconds: 60 } })
  @PublicRoute("device-credential authenticated; the PDP check runs explicitly below")
  @HttpCode(200)
  @Post("capture")
  async capture(@Body() body: CounterOutletSpendDto, @Req() request: FastifyRequest) {
    const principal = await this.authorize.requireDevice(request, resourceFor, "capture");
    return unwrap(
      await this.spends.capture(businessOf(principal), deviceIdOf(principal), body.code),
    );
  }
}

function unwrap(result: CounterOutletSpendResult | OutletSpendError): CounterOutletSpendResult {
  if (typeof result !== "string") return result;
  if (result === "spend_not_found" || result === "outlet_not_found") {
    throw new NotFoundException({
      code: "spend_not_found",
      message: "No such code at this outlet.",
    });
  }
  if (result === "spend_expired") {
    throw new GoneException({ code: result, message: "This code has expired." });
  }
  throw new ConflictException({
    code: result,
    message:
      result === "insufficient_cash"
        ? "The member no longer has that much cash."
        : "This code is no longer open.",
  });
}
