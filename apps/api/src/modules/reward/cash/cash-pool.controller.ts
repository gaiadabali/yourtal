import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  Post,
} from "@nestjs/common";
import type { CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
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
  ): Promise<CashPoolLedger> {
    return unwrap(await this.pools.payDeposit(tenantId, campaignId));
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
  }
}

function fail(error: Error): never {
  throw error;
}
