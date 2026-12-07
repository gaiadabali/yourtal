import { Body, Controller, Get, Param, Put, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  setCompetitionPermitSchema,
  type CompetitionAudit,
  type CompetitionPermit,
  type StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { StaffAction, setStaffAuditContext } from "../../staff/staff-action.decorator";
import { jurisdictionInRegion } from "./competition-gate";
import { CompetitionError, CompetitionService } from "./competition.service";
import { toCompetitionHttp } from "./competition-http";

class SetPermitDto extends createZodDto(setCompetitionPermitSchema) {}

/** The `platform_setting` key these routes are; outside the region_setting.* exclusion. */
const SETTING_KEY = "competition.permits";
const settingAttrs = () => ({ key: SETTING_KEY });

/**
 * GOD's side of competitions: every competition with its draw record and audit trail (admin and
 * ops read), and the per-business permit an admin records before production runs one.
 */
@Controller("api/staff/competitions")
export class StaffCompetitionController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly competitions: CompetitionService,
  ) {}

  @StaffAction("competition.list")
  @Authorize({
    kind: "platform_setting",
    action: "view",
    idFrom: () => SETTING_KEY,
    attrsFrom: settingAttrs,
  })
  @NotValueMoving("A read.")
  @Get()
  async list(@Req() request: FastifyRequest): Promise<{ competitions: StudioCompetition[] }> {
    setStaffAuditContext(request, { targetKind: "platform_setting", targetId: SETTING_KEY });
    return { competitions: await this.competitions.listAll() };
  }

  @StaffAction("competition.audit")
  @Authorize({
    kind: "platform_setting",
    action: "view",
    idFrom: () => SETTING_KEY,
    attrsFrom: settingAttrs,
  })
  @NotValueMoving("A read.")
  @Get(":competitionId/audit")
  async audit(
    @Req() request: FastifyRequest,
    @Param("competitionId") competitionId: string,
  ): Promise<CompetitionAudit> {
    setStaffAuditContext(request, { targetKind: "competition", targetId: competitionId });
    return toCompetitionHttp(() => this.competitions.auditOf(competitionId));
  }

  @StaffAction("competition.permit.set")
  @Authorize({
    kind: "platform_setting",
    action: "set_feature_flag",
    idFrom: () => SETTING_KEY,
    attrsFrom: settingAttrs,
  })
  @NotValueMoving("Sets one business's permit for one jurisdiction to the values sent.")
  @Put("permits")
  async setPermit(
    @Req() request: FastifyRequest,
    @Body() body: SetPermitDto,
  ): Promise<CompetitionPermit> {
    const actor = await this.principals.resolve(request);
    return toCompetitionHttp(async () => {
      const region = await this.competitions.businessRegion(body.businessId);
      if (!jurisdictionInRegion(region, body.jurisdiction)) {
        throw new CompetitionError("competition_jurisdiction_region");
      }
      setStaffAuditContext(request, {
        targetKind: "business",
        targetId: body.businessId,
        region,
        detail: {
          jurisdiction: body.jurisdiction,
          status: body.status,
          permitRef: body.permitRef ?? null,
        },
      });
      return this.competitions.setPermit({
        businessId: body.businessId,
        jurisdiction: body.jurisdiction,
        status: body.status,
        permitRef: body.permitRef,
        region,
        setBy: actor.id,
      });
    });
  }
}
