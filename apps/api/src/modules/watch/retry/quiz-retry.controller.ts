import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import { isQuietHours } from "@yourtal/contracts/me/quiet-hours";
import { IDENTITY_CHECK_REQUIRED } from "@yourtal/contracts/identity/earning-check";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import {
  quizRetrySubmitSchema,
  type QuizRetryResult,
  type QuizRetryStarted,
  type QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";
import { ageBandFrom, ageYearsFrom } from "@yourtal/jurisdiction/age";
import { Authorize } from "../../../shared/authz/authorize.decorator";
import { PrincipalService } from "../../../shared/authz/principal.service";
import type { PrincipalResolver } from "../../../shared/authz/principal-resolver";
import { Idempotent, NotValueMoving } from "../../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../../shared/rate-limit/rate-limit.decorator";
import { EARNING_IDENTITY_CHECK } from "../../auth/earning-check/earning-identity-check";
import type { EarningIdentityCheck } from "../../auth/earning-check/earning-identity-check";
import { CAMPAIGN_REPOSITORY } from "../../campaign/persistence/campaign.repository";
import type { CampaignRepository } from "../../campaign/persistence/campaign.repository";
import { USER_PROFILE_REPOSITORY } from "../../identity/persistence/user-profile.repository";
import type {
  StoredUserProfile,
  UserProfileRepository,
} from "../../identity/persistence/user-profile.repository";
import { WATCH_SESSION_REPOSITORY } from "../persistence/drizzle-watch-session.repository";
import type { WatchSessionRepository } from "../persistence/drizzle-watch-session.repository";
import { assertRetriesApply, QuizRetryService } from "./quiz-retry.service";
import { RetrySubmission } from "./retry-submission";

/** A submitted retry replays for as long as the retry window can run. */
const SUBMIT_RETENTION_MS = 8 * 24 * 60 * 60 * 1_000;

/**
 * Best-score retries on a completed `per_question` session (owner decision
 * 2026-12-04): where the viewer stands, open an attempt, submit it once.
 * Every limit (window, cool-downs, daily cap, rewatch after failed retries)
 * is judged here from the region's `quiz_retry_policy`, never the client's
 * word; a retry answers with its score only, never which answers were right.
 */
@Controller("api/watch/sessions")
export class QuizRetryController {
  constructor(
    @Inject(PrincipalService) private readonly principals: PrincipalResolver,
    @Inject(WATCH_SESSION_REPOSITORY) private readonly sessions: WatchSessionRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    @Inject(EARNING_IDENTITY_CHECK) private readonly identityCheck: EarningIdentityCheck,
    private readonly retries: QuizRetryService,
    private readonly submission: RetrySubmission,
  ) {}

  @Authorize({ kind: "campaign_view", action: "resume_session" })
  @NotValueMoving("A read of where this session's retries stand.")
  @Get(":sessionId/retries")
  async status(
    @Req() request: FastifyRequest,
    @Param("sessionId") sessionId: string,
  ): Promise<QuizRetryStatus> {
    const { session, terms, profile } = await this.load(request, sessionId);
    return this.retries.status(session, terms, profile.region, new Date());
  }

  @Authorize({ kind: "campaign_view", action: "earn" })
  @NotValueMoving(
    "Opens a retry, or returns the one still open: one open retry per session (quiz_attempt_one_open_retry), so a repeat hands back the same attempt. Moves no value; a submitted retry whose top-up was never recorded is replayed under its own attempt key.",
  )
  @RateLimit({ routeId: "watch.retry.start", identity: { max: 30, windowSeconds: 60 } })
  @Post(":sessionId/retries")
  async start(
    @Req() request: FastifyRequest,
    @Param("sessionId") sessionId: string,
  ): Promise<QuizRetryStarted> {
    const { session, terms, profile } = await this.load(request, sessionId);
    const now = new Date();
    // The same checks a new reward session gets (watch.controller.ts `start`).
    const ageBand = ageBandFrom(ageYearsFrom(profile.dateOfBirth, now));
    if (ageBand === "teen" && isQuietHours(now, profile.timezone)) {
      throw new ForbiddenException({
        code: "teen_quiet_hours",
        message:
          "Reward sessions pause during quiet hours (21:00-07:00). Try again in the morning.",
      });
    }
    const identity = await this.identityCheck.verdictFor(session.userId, profile.region);
    if (!identity.mayEarn) {
      throw new ForbiddenException({
        code: IDENTITY_CHECK_REQUIRED,
        message: "Finish checking your account before trying again.",
        missing: [...identity.missing],
      });
    }
    await this.submission.recoverUnrecorded(session, terms, payeeOf(profile), now);
    return this.retries.start(session, terms, profile.region, now);
  }

  @Authorize({ kind: "campaign_view", action: "watch_rewarded" })
  @Idempotent({ retentionMs: SUBMIT_RETENTION_MS })
  @RateLimit({ routeId: "watch.retry.submit", identity: { max: 30, windowSeconds: 60 } })
  @Post(":sessionId/retries/:attemptId/submit")
  async submit(
    @Req() request: FastifyRequest,
    @Param("sessionId") sessionId: string,
    @Param("attemptId") attemptId: string,
    @Body() body: unknown,
  ): Promise<QuizRetryResult> {
    const parsed = quizRetrySubmitSchema.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("A retry is submitted as a list of answers.");
    }
    const { session, terms, profile } = await this.load(request, sessionId);
    return this.submission.submit(
      session,
      terms,
      payeeOf(profile),
      attemptId,
      parsed.data,
      new Date(),
    );
  }

  /** The caller's own completed `per_question` session, with its FROZEN terms; anything else 404s. */
  private async load(
    request: FastifyRequest,
    sessionId: string,
  ): Promise<{ session: WatchSession; terms: CampaignTerms; profile: StoredUserProfile }> {
    const session = await this.sessions.findById(sessionId);
    if (session === null || session.userId !== (await this.principals.resolve(request)).id) {
      throw new NotFoundException("No such watch session.");
    }
    const terms = await this.campaigns.termsVersionDetails(
      session.campaignId,
      session.termsVersion,
    );
    if (terms === null)
      throw new NotFoundException("This session's terms version no longer exists.");
    assertRetriesApply(session, terms);
    const profile = await this.profiles.findByUserId(session.userId);
    if (profile === null)
      throw new ForbiddenException("No account profile found for this session.");
    return { session, terms, profile };
  }
}

function payeeOf(profile: StoredUserProfile) {
  return { region: profile.region, trustTier: profile.trustTier };
}
