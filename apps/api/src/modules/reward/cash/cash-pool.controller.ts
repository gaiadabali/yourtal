import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import { payDepositSchema, type CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { Idempotent } from "../../../shared/idempotency/idempotent.decorator";
import { campaignIdOf } from "../basket.controller";
import { CashPoolService, type CashPoolError } from "./cash-pool.service";

const DEPOSIT_RETENTION_MS = 24 * 60 * 60_000;

/** docs/16 AA2: the cash pool's deposit and reconciliation rows, in Studio. */
@Controller("api/:tenantId/studio/campaigns/:campaignId/basket")
export class CashPoolController {
  constructor(private readonly pools: CashPoolService) {}

  @Authorize({ kind: "campaign", action: "view", idFrom: (request) => campaignIdOf(request) })
  @Get("cash-ledger")
  async ledger(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
  ): Promise<CashPoolLedger> {
    return unwrap(await this.pools.ledger(tenantId, campaignId));
  }

  @Idempotent({ retentionMs: DEPOSIT_RETENTION_MS })
  @Authorize({ kind: "campaign", action: "edit", idFrom: (request) => campaignIdOf(request) })
  @HttpCode(200)
  @Post("deposit")
  async deposit(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
    // The body is optional (a plain deposit sends none), so it is parsed here, not by the global pipe.
    @Body() raw: unknown,
  ): Promise<CashPoolLedger> {
    const body = payDepositSchema.safeParse(raw ?? {});
    if (!body.success) {
      throw new BadRequestException({
        code: "invalid_body",
        message: "The uplift is a whole amount.",
      });
    }
    return unwrap(await this.pools.payDeposit(tenantId, campaignId, body.data.upliftMinor ?? 0));
  }
}

function unwrap(result: CashPoolLedger | CashPoolError): CashPoolLedger {
  if (typeof result !== "string") return result;
  switch (result) {
    case "campaign_not_found":
      return fail(new NotFoundException({ code: result, message: "No such campaign." }));
    case "no_cash_pool":
      return fail(new NotFoundException({ code: result, message: "This basket holds no cash." }));
    case "cash_sim_disabled":
      return fail(
        new ConflictException({ code: result, message: "Cash rewards are not available here." }),
      );
    case "deposit_already_paid":
      return fail(new ConflictException({ code: result, message: "The deposit is already paid." }));
    case "partner_outlets_off":
      return fail(
        new ConflictException({
          code: result,
          message: "Partner outlet uplift is not available here.",
        }),
      );
    case "uplift_already_funded":
      return fail(
        new ConflictException({ code: result, message: "The uplift is already set aside." }),
      );
    case "pool_settled":
      return fail(
        new ConflictException({ code: result, message: "This campaign's pool is closed." }),
      );
  }
}

function fail(error: Error): never {
  throw error;
}
