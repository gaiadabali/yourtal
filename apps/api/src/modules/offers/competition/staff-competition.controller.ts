import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Put, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  createCompetitionSchema,
  setCompetitionPermitSchema,
  type CompetitionAudit,
  type CompetitionPermit,
  type StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import type { StaffCompetitionList } from "@yourtal/contracts/competition/god-draw";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { StaffAction, setStaffAuditContext } from "../../staff/staff-action.decorator";
import { jurisdictionInRegion } from "./competition-gate";
import { CompetitionError, CompetitionService } from "./competition.service";
import { toCompetitionHttp } from "./competition-http";
import { GodDrawService } from "./god-draw.service";

class SetPermitDto extends createZodDto(setCompetitionPermitSchema) {}
class CreateGodDrawDto extends createZodDto(createCompetitionSchema) {}

/** The `platform_setting` key these routes are; outside the region_setting.* exclusion. */
const SETTING_KEY = "competition.permits";
const settingAttrs = () => ({ key: SETTING_KEY });
/** GOD's own draw (WP5-T3): its own key, so policy can tell it from permits later. */
const GOD_DRAW_KEY = "competition.god_draws";
const godDrawAttrs = () => ({ key: GOD_DRAW_KEY });

/**
 * GOD's side of competitions: every competition with its draw record and audit trail (admin and
 * ops read), and the per-business permit an admin records before production runs one.
 */
@Controller("api/staff/competitions")
export class StaffCompetitionController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly competitions: CompetitionService,
    private readonly godDraws: GodDrawService,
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
  async list(@Req() request: FastifyRequest): Promise<StaffCompetitionList> {
    setStaffAuditContext(request, { targetKind: "platform_setting", targetId: SETTING_KEY });
    return {
      competitions: await this.competitions.listAll(),
      godDraw: { enabled: this.godDraws.enabled },
    };
  }

  @StaffAction("competition.god_draw.create")
  @Authorize({
    kind: "platform_setting",
    action: "set_feature_flag",
    idFrom: () => GOD_DRAW_KEY,
    attrsFrom: godDrawAttrs,
  })
  @NotValueMoving(
    "Creates one GOD draw for one state; no money or points move, no prize is funded.",
  )
  @Post("god-draws")
  async createGodDraw(
    @Req() request: FastifyRequest,
    @Body() body: CreateGodDrawDto,
  ): Promise<StudioCompetition> {
    const actor = await this.principals.resolve(request);
    return toCompetitionHttp(async () => {
      const created = await this.godDraws.create(actor.id, body);
      setStaffAuditContext(request, {
        targetKind: "competition",
        targetId: created.competitionId,
        region: created.region,
        detail: { jurisdiction: created.jurisdiction, mode: created.mode },
      });
      return created;
    });
  }

  @StaffAction("competition.god_draw.draw")
  @Authorize({
    kind: "platform_setting",
    action: "set_feature_flag",
    idFrom: () => GOD_DRAW_KEY,
    attrsFrom: godDrawAttrs,
  })
  @NotValueMoving("A draw runs once: the row lock and its state make a repeat a 409.")
  @Post(":competitionId/draw")
  @HttpCode(HttpStatus.OK)
  async drawGodDraw(
    @Req() request: FastifyRequest,
    @Param("competitionId") competitionId: string,
  ): Promise<StudioCompetition> {
    setStaffAuditContext(request, { targetKind: "competition", targetId: competitionId });
    const actor = await this.principals.resolve(request);
    return toCompetitionHttp(() => this.godDraws.draw(actor.id, competitionId));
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
