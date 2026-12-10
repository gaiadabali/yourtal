import {
  ConflictException,
  Controller,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  staffOutletSettlementQuerySchema,
  type StaffOutletSettlement,
  type StaffOutletSettlementList,
} from "@yourtal/contracts/reward/outlet-settlement";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { PrincipalService } from "../../../shared/authz/principal.service";
import { Idempotent, NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { OutletSettlementService } from "../../reward/outlets/outlet-settlements";
import { PARTNER_OUTLETS } from "../../reward/reward.tokens";
import { StaffAction, setStaffAuditContext } from "../staff-action.decorator";

class StaffOutletSettlementQueryDto extends createZodDto(staffOutletSettlementQuerySchema) {}

const APPROVE_RETENTION_MS = 24 * 60 * 60_000;

/**
 * WP2-T5: finance's outlet settlements. Finance reads the queue and approves; approving sends the
 * transfer through the payout driver (demo money, paysim on staging). Every other staff role,
 * business roles, members and devices are refused (`outlet_settlement.yaml`).
 */
@Controller("api/staff/outlet-settlements")
export class StaffOutletSettlementsController {
  constructor(
    private readonly settlements: OutletSettlementService,
    private readonly principals: PrincipalService,
    @Inject(PARTNER_OUTLETS) private readonly enabled: boolean,
  ) {}

  @StaffAction("outlet_settlement.view_queue")
  @Authorize({ kind: "outlet_settlement", action: "view", idFrom: () => "queue" })
  @NotValueMoving("A read.")
  @Get()
  async list(
    @Req() request: FastifyRequest,
    @Query() query: StaffOutletSettlementQueryDto,
  ): Promise<StaffOutletSettlementList> {
    setStaffAuditContext(request, {
      targetKind: "outlet_settlement",
      targetId: "queue",
      ...(query.state === undefined ? {} : { detail: { state: query.state } }),
    });
    if (!this.enabled) return { available: false, settlements: [] };
    return { available: true, settlements: await this.settlements.listForStaff(query.state) };
  }

  @StaffAction("outlet_settlement.approve")
  @Idempotent({ retentionMs: APPROVE_RETENTION_MS })
  @Authorize({
    kind: "outlet_settlement",
    action: "approve",
    idFrom: (request) => (request.params as { settlementId: string }).settlementId,
  })
  @HttpCode(200)
  @Post(":settlementId/approve")
  async approve(
    @Req() request: FastifyRequest,
    @Param("settlementId", ParseUUIDPipe) settlementId: string,
  ): Promise<StaffOutletSettlement> {
    setStaffAuditContext(request, { targetKind: "outlet_settlement", targetId: settlementId });
    if (!this.enabled) {
      throw new ConflictException({
        code: "feature_off",
        message: "Partner outlets are not available here.",
      });
    }
    const actor = await this.principals.resolve(request);
    const result = await this.settlements.approve(settlementId, actor.id);
    if (result === "settlement_not_found") {
      throw new NotFoundException({ code: result, message: "No such settlement." });
    }
    return result;
  }
}
