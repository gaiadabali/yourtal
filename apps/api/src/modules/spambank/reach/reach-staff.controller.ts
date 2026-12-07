import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import { staffBlockDecisionSchema } from "@yourtal/contracts/spambank/reach";
import type { StaffSenderBlocks } from "@yourtal/contracts/spambank/reach";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { StaffAction, setStaffAuditContext } from "../../staff/staff-action.decorator";
import { SpambankReachService } from "./reach.service";

class DecisionDto extends createZodDto(staffBlockDecisionSchema) {}

/**
 * Staff review of group blocks (theme 8): the senders members shut out in the staff member's own region,
 * with any appeal, and the decision to lift or uphold. Same Cerbos resource as the leads list, because it
 * is the same population of brands: `support` reads, `ops` decides. No member identity is shown.
 */
@Controller("api/staff/spambank/blocks")
export class SpambankBlocksStaffController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly reach: SpambankReachService,
  ) {}

  @StaffAction("spambank.blocks.list")
  @Authorize({ kind: "spambank_lead", action: "view", idFrom: () => "self" })
  @Get()
  async list(@Req() request: FastifyRequest): Promise<StaffSenderBlocks> {
    const { attr } = await this.principals.resolve(request);
    setStaffAuditContext(request, {
      targetKind: "spambank_blocks",
      targetId: "list",
      region: attr.jurisdiction,
    });
    return this.reach.staffList(attr.jurisdiction);
  }

  @StaffAction("spambank.blocks.decide")
  @Authorize({ kind: "spambank_lead", action: "update", idFrom: () => "self" })
  @NotValueMoving("Sets the block to lifted or upheld; a repeat finds it already decided.")
  @Post(":domain/decision")
  @HttpCode(HttpStatus.NO_CONTENT)
  async decide(
    @Param("domain") domain: string,
    @Body() body: DecisionDto,
    @Req() request: FastifyRequest,
  ): Promise<void> {
    const principal = await this.principals.resolve(request);
    setStaffAuditContext(request, {
      targetKind: "spambank_block",
      targetId: domain.toLowerCase(),
      region: principal.attr.jurisdiction,
      detail: { outcome: body.outcome },
    });
    await this.reach.staffDecide(
      principal.attr.jurisdiction,
      domain,
      principal.id,
      body.outcome,
      body.reason,
    );
  }
}
