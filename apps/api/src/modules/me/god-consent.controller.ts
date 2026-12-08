import { Body, Controller, Get, Inject, Post, Req } from "@nestjs/common";
import { BadRequestException, ConflictException } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { GOD_GROUP_NOTICE, isInGod, shouldBeAsked } from "@yourtal/consent/god-group-notice";
import type { GodConsentRecord } from "@yourtal/consent/god-group-notice";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { AsyncPrincipalResolver } from "../../shared/authz/async-principal-resolver";
import { GOD_CONSENT_REPOSITORY } from "../identity/persistence/god-consent.repository";
import type { GodConsentRepository } from "../identity/persistence/god-consent.repository";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { requireRegion } from "./require-region";

const decideBody = z.object({
  decision: z.enum(["accepted", "declined"]),
  /** The version the person was shown, so a page left open across a new version cannot accept it. */
  noticeVersion: z.string().min(1).max(32),
});

/**
 * `GET`/`POST /api/me/god-consent` and `POST /api/me/god-consent/withdraw`
 * (god/TASKS.md 9.1.b/9.1.f): the caller's own decision on the GOD Group
 * Privacy Notice.
 *
 * An existing account is asked on its next sign-in (`ask`), with Accept and
 * Not now. Not now records `declined` and changes nothing else: the app keeps
 * working, the person stays out of GOD, and they are asked again only when the
 * notice version changes. Anyone may ask to stop through the request form
 * (`withdraw`, founder Q4).
 *
 * Same `me` actions as `/api/me/consents` (`view_consents`/`update_consent`):
 * it is the same kind of answer about the caller's own account.
 */
@Controller("api/me/god-consent")
export class GodConsentController {
  constructor(
    private readonly principals: AsyncPrincipalResolver,
    @Inject(GOD_CONSENT_REPOSITORY) private readonly consents: GodConsentRepository,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
  ) {}

  @Authorize({ kind: "me", action: "view_consents" })
  @NotValueMoving("A read of the caller's own GOD notice decision.")
  @Get()
  async status(@Req() request: FastifyRequest) {
    const principal = await this.principals.resolve(request);
    return this.view(principal.id);
  }

  @NotValueMoving(
    "Append-only: a retried decision adds a duplicate row, and only the newest one counts.",
  )
  @Authorize({ kind: "me", action: "update_consent" })
  @Post()
  async decide(@Req() request: FastifyRequest, @Body() body: unknown) {
    const parsed = decideBody.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("A decision needs decision and noticeVersion.");
    }
    const principal = await this.principals.resolve(request);
    if (parsed.data.noticeVersion !== GOD_GROUP_NOTICE.version) {
      throw new ConflictException({
        code: "notice_changed",
        message: "The notice has changed since this page was opened.",
      });
    }

    // Taking back an acceptance is a withdrawal (`withdraw`), not a "Not now".
    if (parsed.data.decision === "declined") {
      const current = await this.consents.current(principal.id);
      if (
        current !== null &&
        current.decision === "accepted" &&
        current.noticeVersion === GOD_GROUP_NOTICE.version
      ) {
        throw new ConflictException({
          error: "already_accepted",
          code: "already_accepted",
          message: "Use the withdrawal request to take back an acceptance.",
        });
      }
    }

    const region = await requireRegion(this.profiles, principal.id);
    await this.consents.append(
      {
        userId: principal.id,
        region,
        decision: parsed.data.decision,
        method: "next_sign_in",
      },
      new Date(),
    );
    return this.view(principal.id);
  }

  @NotValueMoving(
    "Append-only: a retried withdrawal adds a second withdrawn row; the outcome is the same.",
  )
  @Authorize({ kind: "me", action: "update_consent" })
  @Post("withdraw")
  async withdraw(@Req() request: FastifyRequest) {
    const principal = await this.principals.resolve(request);
    const region = await requireRegion(this.profiles, principal.id);
    await this.consents.append(
      { userId: principal.id, region, decision: "withdrawn", method: "request" },
      new Date(),
    );
    return this.view(principal.id);
  }

  private async view(userId: string) {
    const current = await this.consents.current(userId);
    return {
      notice: GOD_GROUP_NOTICE,
      current: current === null ? null : publicView(current),
      ask: shouldBeAsked(current),
      inGod: isInGod(current),
    };
  }
}

/** Never the user id: the caller knows who they are. */
function publicView(record: GodConsentRecord) {
  return {
    noticeVersion: record.noticeVersion,
    decision: record.decision,
    method: record.method,
    decidedAt: record.recordedAt,
  };
}
