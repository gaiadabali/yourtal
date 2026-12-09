import { Body, Controller, Get, HttpCode, HttpStatus, Param, Post, Req } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { createZodDto } from "nestjs-zod";
import {
  createCompetitionSchema,
  type MemberCompetition,
  type MemberCompetitionList,
  type StudioCompetition,
  type StudioCompetitionList,
} from "@yourtal/contracts/competition/competition";
import type { CompetitionEntryForm } from "@yourtal/contracts/competition/competition-entry";
import type { MemberGodDraw } from "@yourtal/contracts/competition/god-draw";
import { AsyncPrincipalResolver } from "../../../shared/authz/async-principal-resolver";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { personOf } from "../../avatar/avatar.controller";
import { offerParam } from "../offer-params";
import { CompetitionService } from "./competition.service";
import { toCompetitionHttp } from "./competition-http";
import { GodDrawService } from "./god-draw.service";

class CreateCompetitionDto extends createZodDto(createCompetitionSchema) {}

const competitionIdOf = (request: FastifyRequest): string => offerParam(request, "competitionId");

/** Studio: a business creates its competitions, sees entries as avatars, and draws. */
@Controller("api/:tenantId/studio/competitions")
export class StudioCompetitionController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly competitions: CompetitionService,
  ) {}

  @Authorize({ kind: "campaign", action: "view" })
  @NotValueMoving("A read.")
  @Get()
  async list(@Param("tenantId") tenantId: string): Promise<StudioCompetitionList> {
    const [competitions, availability] = await Promise.all([
      this.competitions.listForBusiness(tenantId),
      this.competitions.availability(tenantId),
    ]);
    return { competitions, availability };
  }

  @RateLimit({ routeId: "studio.competitions.create", identity: { max: 20, windowSeconds: 3600 } })
  @NotValueMoving(
    "Creates a competition; no money or points move, and the prize is the business's.",
  )
  @Authorize({ kind: "campaign", action: "create" })
  @Post()
  async create(
    @Req() request: FastifyRequest,
    @Param("tenantId") tenantId: string,
    @Body() body: CreateCompetitionDto,
  ): Promise<StudioCompetition> {
    const actor = await this.principals.resolve(request);
    return toCompetitionHttp(async () => {
      const region = await this.competitions.businessRegion(tenantId);
      return this.competitions.create({ id: tenantId, region }, actor.id, body);
    });
  }

  @Authorize({ kind: "campaign", action: "view", idFrom: competitionIdOf })
  @NotValueMoving("A read: entries as avatars only.")
  @Get(":competitionId/entries")
  async entries(
    @Param("tenantId") tenantId: string,
    @Param("competitionId") competitionId: string,
  ) {
    return toCompetitionHttp(() => this.competitions.entriesForBusiness(tenantId, competitionId));
  }

  @NotValueMoving("A competition draws once: the row lock and its state make a repeat a 409.")
  @Authorize({ kind: "campaign", action: "edit", idFrom: competitionIdOf })
  @Post(":competitionId/draw")
  @HttpCode(HttpStatus.OK)
  async draw(
    @Req() request: FastifyRequest,
    @Param("tenantId") tenantId: string,
    @Param("competitionId") competitionId: string,
  ): Promise<StudioCompetition> {
    const actor = await this.principals.resolve(request);
    return toCompetitionHttp(() => this.competitions.draw(tenantId, actor.id, competitionId));
  }
}

/** Members: browse, see the avatar-filled form, enter once, and the list of their own entries. */
@Controller("api/competitions")
export class MemberCompetitionController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    private readonly competitions: CompetitionService,
    private readonly godDraws: GodDrawService,
  ) {}

  @Authorize({ kind: "competition", action: "view" })
  @NotValueMoving("A read.")
  @Get()
  async list(@Req() request: FastifyRequest): Promise<MemberCompetitionList> {
    const person = personOf(await this.principals.resolve(request));
    return { competitions: await this.competitions.listForMember(person) };
  }

  @Authorize({ kind: "competition", action: "view" })
  @NotValueMoving("A read.")
  @Get("mine")
  async mine(@Req() request: FastifyRequest): Promise<MemberCompetitionList> {
    const person = personOf(await this.principals.resolve(request));
    return { competitions: await this.competitions.myEntries(person) };
  }

  /** WP5-T3: where the caller stands with GOD's draw (`off` while GOD_DRAW is off). */
  @Authorize({ kind: "competition", action: "view" })
  @NotValueMoving("A read.")
  @Get("god-draw")
  async godDraw(@Req() request: FastifyRequest): Promise<MemberGodDraw> {
    const person = personOf(await this.principals.resolve(request));
    return toCompetitionHttp(() => this.godDraws.statusFor(person));
  }

  @Authorize({ kind: "competition", action: "view" })
  @NotValueMoving("A read.")
  @Get(":competitionId")
  async view(
    @Req() request: FastifyRequest,
    @Param("competitionId") competitionId: string,
  ): Promise<MemberCompetition> {
    const person = personOf(await this.principals.resolve(request));
    return toCompetitionHttp(() => this.competitions.view(person, competitionId));
  }

  @Authorize({ kind: "competition", action: "enter" })
  @NotValueMoving("Reads the avatar to fill the form; the first read of an older account makes it.")
  @Get(":competitionId/entry-form")
  async form(
    @Req() request: FastifyRequest,
    @Param("competitionId") competitionId: string,
  ): Promise<CompetitionEntryForm> {
    const person = personOf(await this.principals.resolve(request));
    return toCompetitionHttp(() => this.competitions.entryForm(person, competitionId));
  }

  @RateLimit({ routeId: "competitions.enter", identity: { max: 30, windowSeconds: 3600 } })
  @NotValueMoving("One entry per member per competition (a UNIQUE); a repeat is a 409, no stake.")
  @Authorize({ kind: "competition", action: "enter" })
  @Post(":competitionId/entries")
  async enter(
    @Req() request: FastifyRequest,
    @Param("competitionId") competitionId: string,
  ): Promise<MemberCompetition> {
    const person = personOf(await this.principals.resolve(request));
    return toCompetitionHttp(() => this.competitions.enter(person, competitionId));
  }
}
