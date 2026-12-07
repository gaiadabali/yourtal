import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Put,
  Req,
} from "@nestjs/common";
import type { HttpException } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  consentedSourceSchema,
  setOccupationSchema,
  setSourceSchema,
  type MyProfile,
} from "@yourtal/contracts/profile/api";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { PrincipalService } from "../../shared/authz/principal.service";
import type { PrincipalResolver } from "../../shared/authz/principal-resolver";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { ProfileLevelService, type ProfileRefusal } from "./profile-level.service";

/**
 * `GET /api/me/profile`, `PUT /api/me/profile/occupation` and
 * `PUT /api/me/profile/sources/{source}` (owner 2026-12-07): the member's
 * own levelled profile. Same `me` actions as `/api/me/consents`, since a
 * source switch is a consent decision about the caller's own account.
 */
@Controller("api/me/profile")
export class ProfileController {
  constructor(
    @Inject(PrincipalService) private readonly principals: PrincipalResolver,
    @Inject(USER_PROFILE_REPOSITORY) private readonly accounts: UserProfileRepository,
    private readonly levels: ProfileLevelService,
  ) {}

  @Authorize({ kind: "me", action: "view_consents" })
  @NotValueMoving("A read of the caller's own profile level.")
  @Get()
  async get(@Req() request: FastifyRequest): Promise<MyProfile> {
    const member = await this.member(request);
    return this.levels.view(member.userId, member.region, member.dateOfBirth);
  }

  @Authorize({ kind: "me", action: "update_consent" })
  @NotValueMoving("A full replacement: the same answer twice ends at the same row.")
  @Put("occupation")
  async setOccupation(@Req() request: FastifyRequest, @Body() body: unknown): Promise<MyProfile> {
    const parsed = setOccupationSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("occupation must be a known code or null.");
    const member = await this.member(request);
    const refusal = await this.levels.setOccupation(member, parsed.data.occupation);
    if (refusal !== null) throw refusalToHttp(refusal);
    return this.levels.view(member.userId, member.region, member.dateOfBirth);
  }

  @Authorize({ kind: "me", action: "update_consent" })
  @NotValueMoving(
    "Append-only consent: a retried switch adds a duplicate record and the newest one counts; " +
      "a repeated off deletes nothing more.",
  )
  @Put("sources/:source")
  async setSource(
    @Req() request: FastifyRequest,
    @Param("source") source: string,
    @Body() body: unknown,
  ): Promise<MyProfile> {
    const which = consentedSourceSchema.safeParse(source);
    if (!which.success) throw new NotFoundException("No such profile source.");
    const parsed = setSourceSchema.safeParse(body);
    if (!parsed.success) throw new BadRequestException("enabled must be true or false.");
    const member = await this.member(request);
    const refusal = await this.levels.setSource(member, which.data, parsed.data.enabled);
    if (refusal !== null) throw refusalToHttp(refusal);
    return this.levels.view(member.userId, member.region, member.dateOfBirth);
  }

  private async member(request: FastifyRequest) {
    const userId = (await this.principals.resolve(request)).id;
    const account = await this.accounts.findByUserId(userId);
    if (account === null) throw new ForbiddenException("No account profile found.");
    return { userId, region: account.region, dateOfBirth: account.dateOfBirth };
  }
}

export function refusalToHttp(refusal: ProfileRefusal): HttpException {
  switch (refusal) {
    case "teen_not_profiled":
      return new ForbiddenException({
        code: refusal,
        message: "Teen accounts are never profiled.",
      });
    case "god_consent_required":
      return new ConflictException({
        code: refusal,
        message: "Accept the GOD Group Privacy Notice first.",
      });
    case "source_off":
      return new ConflictException({
        code: refusal,
        message: "Turn on the work source first.",
      });
  }
}
