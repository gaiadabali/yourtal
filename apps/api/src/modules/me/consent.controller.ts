import { Body, Controller, Get, Inject, Post, Req } from "@nestjs/common";
import { BadRequestException, ForbiddenException } from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import { latestPerPurpose } from "@yourtal/consent/consent-record";
import { processingPurposeSchema } from "@yourtal/consent/purpose";
import { currentPolicyVersion } from "@yourtal/consent/policy-version";
import { PROFILE_LEVEL_PURPOSES, TEEN_CONSENT_NOT_ALLOWED } from "@yourtal/consent/consent-query";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { AsyncPrincipalResolver } from "../../shared/authz/async-principal-resolver";
import { CONSENT_RECORD_REPOSITORY } from "./persistence/consent-record.repository";
import type { ConsentRecordRepository } from "./persistence/consent-record.repository";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { requireRegion } from "./require-region";

const updateBody = z.object({
  purpose: processingPurposeSchema,
  state: z.enum(["granted", "withdrawn"]),
  source: z.enum([
    "settings_toggle",
    "onboarding",
    "contextual_prompt",
    "oidc_consent_screen",
    "import_from_sister_app",
  ]),
});

/**
 * `GET`/`POST /api/me/consents` (5.4.a) — per-purpose consent, append-only.
 * A withdrawal is a new record (never an edit), matching
 * `@yourtal/consent/consent-record`'s own doc comment; `mayUseSignalFor`
 * elsewhere is the only thing that should ever DECIDE from these, this
 * route only ever records and reads back the caller's own answers.
 */
@Controller("api/me/consents")
export class ConsentController {
  constructor(
    // `AsyncPrincipalResolver`, not `PrincipalService`: `ageBand` is one of
    // the attributes only the async, profile-reading resolver populates
    // (see its own doc comment) -- needed below to refuse a teen's grant of
    // `TEEN_CONSENT_NOT_ALLOWED`'s purposes, the same reason
    // `InterestsController` uses it for its own teen gate.
    private readonly principals: AsyncPrincipalResolver,
    @Inject(CONSENT_RECORD_REPOSITORY) private readonly records: ConsentRecordRepository,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
  ) {}

  @Authorize({ kind: "me", action: "view_consents" })
  @NotValueMoving("A read of the caller's own consent history.")
  @Get()
  async list(@Req() request: FastifyRequest) {
    const userId = (await this.principals.resolve(request)).id;
    const all = await this.records.listForUser(userId);
    const latest = latestPerPurpose(all);
    return { consents: [...latest.values()] };
  }

  @NotValueMoving(
    "Append-only: a retried POST with the same purpose/state adds a harmless duplicate " +
      "row, and the read side (latestPerPurpose) only ever looks at the newest.",
  )
  @Authorize({ kind: "me", action: "update_consent" })
  @Post()
  async update(@Req() request: FastifyRequest, @Body() body: unknown) {
    const parsed = updateBody.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("A consent update needs purpose, state and source.");
    }

    // 3.7 Y3: an app's consent is a row in `oidc.app_consent` made by the sign-in consent screen
    // and ended by `DELETE /api/me/connected-apps/:app`; a record written here would mislead.
    if (parsed.data.purpose === "sister_app_profile_sharing") {
      throw new BadRequestException({
        code: "app_consent_not_here",
        message:
          "Apps you sign in to are agreed on their consent screen and removed under Linked apps.",
      });
    }

    // god/TASKS.md 9.1: the GOD notice has its own record and its own flow
    // (`/api/me/god-consent`, registration and the guardian page).
    if (parsed.data.purpose === "god_group_insights") {
      throw new BadRequestException({
        code: "god_consent_not_here",
        message: "The GOD Group Privacy Notice is accepted or withdrawn on its own screen.",
      });
    }

    // The levelled profile's consents are given per source on Your profile,
    // against the GOD notice, and a withdrawal there also deletes that source's data.
    if (PROFILE_LEVEL_PURPOSES.includes(parsed.data.purpose)) {
      throw new BadRequestException({
        code: "profile_consent_not_here",
        message: "Profile sources are turned on and off on Your profile.",
      });
    }

    const principal = await this.principals.resolve(request);

    // 12.4.b (#2): a teen may not self-consent to these purposes -- checked
    // before anything is written, and only on a GRANT (withdrawing one of
    // these back to nothing is always fine, for a teen or anyone else).
    if (
      parsed.data.state === "granted" &&
      principal.attr.ageBand === "teen" &&
      TEEN_CONSENT_NOT_ALLOWED.includes(parsed.data.purpose)
    ) {
      throw new ForbiddenException({
        code: "teen_consent_not_allowed",
        message: "A teen account can't grant this consent.",
      });
    }

    const jurisdiction = await requireRegion(this.profiles, principal.id);
    const version = currentPolicyVersion(jurisdiction);
    if (version === undefined) {
      throw new BadRequestException(`No current consent policy for jurisdiction ${jurisdiction}.`);
    }

    await this.records.append({
      userId: principal.id,
      purpose: parsed.data.purpose,
      jurisdiction,
      policyVersionId: version.id,
      state: parsed.data.state,
      recordedAt: new Date().toISOString(),
      source: parsed.data.source,
    });

    const all = await this.records.listForUser(principal.id);
    return { consents: [...latestPerPurpose(all).values()] };
  }
}
