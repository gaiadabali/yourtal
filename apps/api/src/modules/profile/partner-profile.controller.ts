import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import {
  partnerProfileAttributesSchema,
  type PartnerProfileResult,
} from "@yourtal/contracts/profile/api";
import { CODES_OF_KIND, KINDS_OF_SOURCE } from "@yourtal/contracts/profile/levels";
import { PublicRoute } from "../../shared/authz/authorize.decorator";
import { Idempotent } from "../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../shared/rate-limit/rate-limit.decorator";
import { PartnerAuthGuard } from "../partners/partner-auth.guard";
import { PartnerRateLimitGuard } from "../partners/partner-rate-limit.guard";
import { PUBLIC_REASON, requirePartnerId } from "../partners/partner-actions.controller";
import { PROFILE_REPOSITORY, type ProfileRepository } from "./persistence/profile.repository";
import { isAdult, ProfileLevelService, SWITCH_OF_SOURCE } from "./profile-level.service";

const RETENTION_MS = 24 * 60 * 60 * 1000;

/**
 * `POST /api/partners/profile/attributes` (owner 2026-12-07): Free Tax Returns
 * (occupation), SnapApps (spending categories) and SpamBank (inbox interest
 * categories) push a linked member's aggregated profile codes. HMAC-signed
 * like `/api/partners/actions` (same guard, same rate limit, Idempotency-Key
 * scoped per partner). Each partner may send only its own kind; the codes
 * REPLACE what it sent before. Nothing is stored unless the member, an adult
 * in GOD, has switched that source on: the partner is told
 * `consent_required` and should stop sending. A repeated `intakeRef` is
 * answered from the log and changes nothing.
 */
@Controller("api/partners/profile")
@UseGuards(PartnerAuthGuard, PartnerRateLimitGuard)
export class PartnerProfileController {
  constructor(
    @Inject(PROFILE_REPOSITORY) private readonly profiles: ProfileRepository,
    private readonly levels: ProfileLevelService,
  ) {}

  @Idempotent({ retentionMs: RETENTION_MS, scopeBy: "partner" })
  @RateLimit({ routeId: "partners.profile", ip: { max: 120, windowSeconds: 60 } })
  @PublicRoute(PUBLIC_REASON)
  @Post("attributes")
  @HttpCode(HttpStatus.OK)
  async attributes(
    @Body() body: unknown,
    @Req() request: FastifyRequest,
  ): Promise<PartnerProfileResult> {
    const partnerId = requirePartnerId(request);
    const parsed = partnerProfileAttributesSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException({ code: "validation_failed", message: parsed.error.message });
    }
    const input = parsed.data;
    const feed = await this.profiles.partnerSource(partnerId);
    if (feed === null) {
      throw new ForbiddenException({
        code: "not_a_profile_source",
        message: "This partner does not feed the profile.",
      });
    }
    if (!KINDS_OF_SOURCE[feed.source].includes(input.kind)) {
      throw new BadRequestException({
        code: "wrong_kind",
        message: `This partner sends ${KINDS_OF_SOURCE[feed.source].join(", ")} only.`,
      });
    }
    const unknown = input.codes.filter((code) => !CODES_OF_KIND[input.kind].includes(code));
    if (unknown.length > 0) {
      throw new BadRequestException({ code: "unknown_code", message: unknown.join(", ") });
    }

    const prior = await this.profiles.findIntake(partnerId, input.intakeRef);
    if (prior !== null) return { ...prior, duplicate: true };

    const member = await this.resolveMember(partnerId, feed.oidcSector, input);
    if (!isAdult(member.dateOfBirth)) {
      throw new ForbiddenException({
        code: "teen_not_allowed",
        message: "Teen accounts are never profiled.",
      });
    }

    const switchedOn =
      (await this.levels.inGod(member.userId)) &&
      (await this.levels.enabledSources(member.userId)).has(SWITCH_OF_SOURCE[feed.source]);
    const outcome = switchedOn ? "stored" : "consent_required";
    if (switchedOn) await this.profiles.replace(member, feed.source, input.kind, input.codes);
    const codeCount = switchedOn ? new Set(input.codes).size : 0;
    const first = await this.profiles.recordIntake({
      partnerId,
      intakeRef: input.intakeRef,
      userId: member.userId,
      region: member.region,
      outcome,
      codeCount,
    });
    return { outcome, codeCount, duplicate: !first };
  }

  private async resolveMember(
    partnerId: string,
    sector: string | null,
    input: { linkId?: string | undefined; subject?: string | undefined },
  ) {
    if (input.linkId !== undefined) {
      const linked = await this.profiles.memberByLink(partnerId, input.linkId);
      if (linked === null)
        throw new NotFoundException({ code: "unknown_link", message: "No such link." });
      if (linked.revoked) {
        throw new ConflictException({
          code: "link_revoked",
          message: "The member ended this link.",
        });
      }
      return linked;
    }
    if (sector === null || input.subject === undefined) {
      throw new BadRequestException({
        code: "subject_not_supported",
        message: "This partner names members by linkId.",
      });
    }
    const member = await this.profiles.memberBySubject(sector, input.subject);
    if (member === null) {
      throw new NotFoundException({
        code: "unknown_member",
        message: "No member has this subject.",
      });
    }
    return member;
  }
}
