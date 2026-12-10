import { Controller, Get, Inject, Query, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import { staffCashOutQuerySchema, type StaffCashOutList } from "@yourtal/contracts/staff/cash-outs";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { StaffAction, setStaffAuditContext } from "../staff-action.decorator";
import { STAFF_CASH_OUT_QUEUE, type StaffCashOutQueue } from "./staff-cash-out-queue";

class StaffCashOutQueryDto extends createZodDto(staffCashOutQuerySchema) {}

/**
 * WP1-T8: finance's read-only cash-out queue, newest first, at most 100 rows. `?state=` filters
 * on the request's state. Nothing here moves money or changes a payout.
 */
@Controller("api/staff/cash-outs")
export class StaffCashOutsController {
  constructor(@Inject(STAFF_CASH_OUT_QUEUE) private readonly queue: StaffCashOutQueue) {}

  @StaffAction("cash_out.view_queue")
  @Authorize({ kind: "reward_cash_out", action: "view", idFrom: () => "self" })
  @NotValueMoving("A read.")
  @Get()
  async list(
    @Req() request: FastifyRequest,
    @Query() query: StaffCashOutQueryDto,
  ): Promise<StaffCashOutList> {
    setStaffAuditContext(request, {
      targetKind: "reward_cash_out",
      targetId: "queue",
      ...(query.state === undefined ? {} : { detail: { state: query.state } }),
    });
    return [...(await this.queue.list(query.state))];
  }
}
