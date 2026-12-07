import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  Inject,
  Logger,
  NotFoundException,
  Param,
  Post,
  Req,
} from "@nestjs/common";
import type { FastifyRequest } from "fastify";
import { z } from "zod";
import {
  coverageFraction,
  coveredSeconds,
  mergeCoverage,
  uncoveredGaps,
} from "@yourtal/contracts/watch/coverage";
import { describeRefusal } from "@yourtal/contracts/watch/progress-report";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import { describeCompletionRefusal, judgeCompletion } from "@yourtal/contracts/watch/session";
import { applyUplift, pointsForCompletion } from "@yourtal/contracts/watch/reward-for-completion";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import { adFormatOf, reportFormatOf } from "@yourtal/contracts/campaign/ad-format";
import type { Region } from "@yourtal/contracts/region";
import type { QuizRetryStatus } from "@yourtal/contracts/watch/quiz-retry";
import { toPoints } from "@yourtal/contracts/money";

import { isQuietHours } from "@yourtal/contracts/me/quiet-hours";
import { ageBandFrom, ageYearsFrom } from "@yourtal/jurisdiction/age";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { Idempotent, NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { RateLimit } from "../../shared/rate-limit/rate-limit.decorator";
import { PrincipalService } from "../../shared/authz/principal.service";
import type { PrincipalResolver } from "../../shared/authz/principal-resolver";
import { LEDGER_INTERNAL_CLIENT } from "../../shared/ledger-client/ledger-internal-client";
import type { LedgerInternalClient } from "../../shared/ledger-client/ledger-internal-client";
import { signRewardAttestation } from "../../shared/ledger-client/reward-attestation";
import { USER_PROFILE_REPOSITORY } from "../identity/persistence/user-profile.repository";
import type { UserProfileRepository } from "../identity/persistence/user-profile.repository";
import { CAMPAIGN_REPOSITORY } from "../campaign/persistence/campaign.repository";
import type { CampaignRepository } from "../campaign/persistence/campaign.repository";
import { WATCH_SESSION_REPOSITORY } from "./persistence/drizzle-watch-session.repository";
import type { WatchSessionRepository } from "./persistence/drizzle-watch-session.repository";
import { REWARD_ATTESTATION_SECRET } from "./reward-attestation-secret";
import { CHECKPOINT_SECRET } from "./checkpoint/checkpoint.service";
import { playbackUrl } from "./media/mint-manifest-url";
import { MANIFEST_SIGNING_SECRET } from "./media/manifest-signing-secret";
import { DELIVERY_COVERAGE_READER } from "./delivery-coverage";
import { describeLedgerRefusal } from "./ledger-refusal";
import { WATCH_COMPLETION_HOOK } from "./watch-completion-hook";
import type { WatchCompletionHook } from "./watch-completion-hook";
import type { DeliveryCoverageReader } from "./delivery-coverage";
import { IDENTITY_CHECK_REQUIRED } from "@yourtal/contracts/identity/earning-check";
import type { EarningVerdict, IdentityCheck } from "@yourtal/contracts/identity/earning-check";
import { EARNING_IDENTITY_CHECK } from "../auth/earning-check/earning-identity-check";
import type { EarningIdentityCheck } from "../auth/earning-check/earning-identity-check";
import { questionPlanFor } from "./question-plan";
import { clampTrustTier } from "./trust-tier";
import { QuizRetryService, retriesApply } from "./retry/quiz-retry.service";
import { RetrySubmission } from "./retry/retry-submission";
import { ProfileLevelService } from "../profile/profile-level.service";
import {
  PARTICIPATION_REPOSITORY,
  type ParticipationRepository,
} from "../participation/persistence/participation.repository";
import {
  SESSION_EXTRAS_REPOSITORY,
  type SessionExtrasRepository,
} from "./persistence/session-extras.repository";

const startBody = z.object({ campaignId: z.uuid() });
const progressBody = z.object({
  fromSeconds: z.number().min(0),
  toSeconds: z.number().min(0),
  reportedAt: z.iso.datetime(),
});

/** A day. A watch session is resumable while its campaign runs; a retry is not. */
const SESSION_START_RETENTION_MS = 24 * 60 * 60 * 1_000;

const CONTINUE_WATCHING_LIMIT = 20;

/** The placeholder `startOrResume` writes until `finalizeEarningOutcome` replaces it. */
const PENDING_FUNDING_CHECK = "pending_funding_check";

/** 4.4.e's own formula: twice the video's length, plus an hour of slack. */
function holdTtlSeconds(durationSeconds: number): number {
  return durationSeconds * 2 + 60 * 60;
}

/**
 * Watch sessions. YT-0553, enforcing O-1 and O-4 server-side. 5.1-5.3.
 *
 * ## The client reports; it does not conclude
 *
 * There is no endpoint that accepts "I finished". `complete` re-reads the
 * recorded coverage and decides — the request is a question, not an
 * assertion. That is the whole of decision O-4: completion is playback
 * coverage, never where a playhead sits.
 */
@Controller("api/watch/sessions")
export class WatchController {
  private readonly logger = new Logger("WatchController");

  constructor(
    @Inject(PrincipalService) private readonly principals: PrincipalResolver,
    @Inject(WATCH_SESSION_REPOSITORY) private readonly sessions: WatchSessionRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
    @Inject(USER_PROFILE_REPOSITORY) private readonly profiles: UserProfileRepository,
    @Inject(REWARD_ATTESTATION_SECRET) private readonly attestationSecret: string,
    @Inject(CHECKPOINT_SECRET) private readonly checkpointSecret: string,
    @Inject(MANIFEST_SIGNING_SECRET) private readonly manifestSigningSecret: string,
    @Inject(DELIVERY_COVERAGE_READER) private readonly delivery: DeliveryCoverageReader,
    @Inject(WATCH_COMPLETION_HOOK) private readonly completionHook: WatchCompletionHook,
    @Inject(EARNING_IDENTITY_CHECK) private readonly identityCheck: EarningIdentityCheck,
    private readonly retries: QuizRetryService,
    private readonly retrySubmission: RetrySubmission,
    private readonly levels: ProfileLevelService,
    @Inject(PARTICIPATION_REPOSITORY) private readonly participation: ParticipationRepository,
    @Inject(SESSION_EXTRAS_REPOSITORY) private readonly extras: SessionExtrasRepository,
  ) {}

  @Authorize({ kind: "campaign_view", action: "earn" })
  @Idempotent({ retentionMs: SESSION_START_RETENTION_MS })
  @Post()
  async start(@Req() request: FastifyRequest, @Body() body: unknown) {
    const parsed = startBody.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException("A campaignId is required to start watching.");
    }
    const campaignId = parsed.data.campaignId;

    // 12.2.b: F12's teen quiet hours (21:00-07:00 in the PROFILE's own
    // timezone, never the region's) refuse a new reward session outright --
    // checked before anything else in this handler, so a teen never even
    // reaches the campaign/terms lookups below during quiet hours. Resolved
    // here (not via `AsyncPrincipalResolver`) because this controller
    // already reads the profile row directly a few lines down for the same
    // reason `require-region.ts` gives for the rest of this module: read
    // the profile, not a principal attribute cached at session time.
    const userId = (await this.principals.resolve(request)).id;
    const profile = await this.profiles.findByUserId(userId);
    if (profile !== null) {
      const ageBand = ageBandFrom(ageYearsFrom(profile.dateOfBirth, new Date()));
      if (ageBand === "teen" && isQuietHours(new Date(), profile.timezone)) {
        throw new ForbiddenException({
          code: "teen_quiet_hours",
          message:
            "Reward sessions pause during quiet hours (21:00-07:00). Try again in the morning.",
        });
      }
    }

    const campaign = await this.campaigns.findVisibleById(campaignId);
    if (campaign === null) {
      throw new NotFoundException("No such campaign.");
    }
    // `live`, not merely visible. A paused campaign stays readable so nobody
    // mid-watch is stranded, but starting a NEW attempt against one would
    // promise a reward it is not currently paying (EW-19).
    if (!(await this.campaigns.isLive(campaignId))) {
      throw new ForbiddenException("This campaign is not currently running.");
    }

    // Every-channel participation: an off-line campaign is opened with a verified code.
    const channel = (await this.participation.campaignChannel(campaignId))?.channel ?? "online";
    const redemption =
      channel === "online" ? null : await this.participation.openRedemption(userId, campaignId);
    if (channel !== "online" && redemption === null) {
      throw new ForbiddenException({
        code: "participation_code_required",
        message: "Enter the code from this campaign to take part.",
      });
    }

    const termsVersion = await this.campaigns.currentTermsVersion(campaignId);
    if (termsVersion === null) {
      throw new ForbiddenException("This campaign has no published terms to watch under.");
    }
    const terms = await this.campaigns.termsVersionDetails(campaignId, termsVersion);
    if (terms === null) {
      throw new ForbiddenException("This campaign's current terms could not be read.");
    }

    // F126: no earning before the identity check. Asked before the session
    // starts, so a refused account never takes a hold.
    const identity: EarningVerdict =
      profile === null
        ? { mayEarn: true }
        : await this.identityCheck.verdictFor(userId, profile.region);

    let { session: started, resumed } = await this.sessions.startOrResume({
      userId,
      campaignId,
      termsVersion,
    });
    // Someone who was refused for the check and has since passed it gets a
    // fresh, earning attempt rather than the old non-earning one back.
    if (
      resumed &&
      identity.mayEarn &&
      started.nonEarningReason === IDENTITY_CHECK_REQUIRED &&
      (await this.sessions.supersedeNonEarning(started.id, IDENTITY_CHECK_REQUIRED))
    ) {
      ({ session: started, resumed } = await this.sessions.startOrResume({
        userId,
        campaignId,
        termsVersion,
      }));
    }

    // 10.7.f: the row is inserted non-earning and finalised in a second step.
    // If that step never ran (the ledger hold threw, the process died), the
    // session is stuck on the placeholder, and resuming it must not skip the
    // decision or the viewer watches to the end for nothing.
    const needsEarningDecision =
      !resumed ||
      (started.nonEarning &&
        started.nonEarningReason === PENDING_FUNDING_CHECK &&
        started.holdId === null);
    if (needsEarningDecision) {
      const upliftBps =
        profile === null
          ? 0
          : (await this.levels.levelFor(userId, profile.region, profile.dateOfBirth)).upliftBps;
      const outcome = identity.mayEarn
        ? await this.decideEarningOutcome(
            userId,
            campaignId,
            started.id,
            terms.durationSeconds,
            upliftBps,
          )
        : { nonEarning: true, nonEarningReason: IDENTITY_CHECK_REQUIRED, holdId: null };
      // Frozen with the session like its terms version: a level reached later pays from the next session.
      await this.extras.setUplift(started.id, outcome.holdId === null ? 0 : upliftBps);
      await this.sessions.finalizeEarningOutcome(started.id, outcome);
    }
    if (channel !== "online" && redemption !== null && redemption.sessionId !== started.id) {
      await this.extras.markCodeParticipation(started.id, channel, terms.durationSeconds);
      await this.participation.attachSession(redemption.id, started.id);
    }
    const session = (await this.sessions.findById(started.id)) ?? started;
    const identityCheck: IdentityCheck | undefined =
      session.nonEarningReason === IDENTITY_CHECK_REQUIRED && !identity.mayEarn
        ? { missing: [...identity.missing] }
        : undefined;
    const plan = questionPlanFor(session.id, terms, this.checkpointSecret);
    const format = adFormatOf(campaign);

    return {
      session,
      // docs/16 Y/AA7: what the player shows. Image and audio files are signed per session like a video.
      format,
      durationSeconds: terms.durationSeconds,
      // The frozen terms' own count and placement, so the player never guesses either.
      questionsExpected: plan.schedule.length,
      questionPlacement: plan.placement,
      alreadyEarned: session.nonEarningReason === "already_earned",
      // F126: what the viewer still has to do before this would earn.
      ...(identityCheck === undefined ? {} : { identityCheck }),
      // 5.6.a: a per-session manifest URL, signed with the same scheme
      // `/api/internal/hls-auth` verifies for nginx.
      manifestUrl: playbackUrl({
        secret: this.manifestSigningSecret,
        format,
        hlsUrl: campaign.hlsUrl,
        mediaUrl: campaign.mediaUrl ?? null,
        sessionId: session.id,
        durationSeconds: terms.durationSeconds,
      }),
    };
  }

  /** Decides `nonEarning`/`holdId` for a FRESH session. Never called on a resumed one. */
  private async decideEarningOutcome(
    userId: string,
    campaignId: string,
    sessionId: string,
    durationSeconds: number,
    upliftBps: number,
  ): Promise<{ nonEarning: boolean; nonEarningReason: string | null; holdId: string | null }> {
    if (await this.sessions.hasBeenGranted(userId, campaignId)) {
      return { nonEarning: true, nonEarningReason: "already_earned", holdId: null };
    }

    const rewardConfig = await this.campaigns.rewardConfigFor(campaignId);
    if (rewardConfig === null) {
      return { nonEarning: true, nonEarningReason: "no_funding_configured", holdId: null };
    }

    // 14.2: the hold also reserves room in the campaign's budget and today's
    // cap, so a viewer told they can earn is paid at the end.
    const held = await this.ledger.hold({
      allocationId: rewardConfig.allocationId,
      // The session's most, with its profile uplift: the grant at the end can then always be paid.
      points: toPoints(
        applyUplift(
          rewardConfig.rewardPointsPerCompletion + rewardConfig.accuracyBonusPoints,
          upliftBps,
        ),
      ),
      sagaId: `watch-hold:${sessionId}`,
      ttlSeconds: holdTtlSeconds(durationSeconds),
      campaignId,
    });
    if (held.isErr()) {
      return {
        nonEarning: true,
        nonEarningReason: describeLedgerRefusal(held.error),
        holdId: null,
      };
    }
    return { nonEarning: false, nonEarningReason: null, holdId: held.value.holdId };
  }

  @Authorize({ kind: "me", action: "view_continue_watching" })
  @NotValueMoving("A read of the caller's own unfinished sessions.")
  @Get()
  async listActive(@Req() request: FastifyRequest) {
    const userId = (await this.principals.resolve(request)).id;
    const active = await this.sessions.listActiveForUser(userId, CONTINUE_WATCHING_LIMIT);
    const rows = await Promise.all(
      active.map(async (session) => {
        // A campaign that left the catalogue is not worth resuming.
        const campaign = await this.campaigns.findVisibleById(session.campaignId);
        if (campaign === null) return null;
        const coverage = await this.sessions.coverageFor(session.id);
        return {
          sessionId: session.id,
          campaignId: session.campaignId,
          lastProgressAt: session.lastProgressAt,
          coveredSeconds: coveredSeconds(coverage),
          durationSeconds: campaign.durationSeconds,
        };
      }),
    );
    return { sessions: rows.filter((row) => row !== null) };
  }

  @Authorize({ kind: "campaign_view", action: "resume_session" })
  @NotValueMoving("A read. Resuming reports what was already recorded.")
  @Get(":sessionId")
  async resume(@Req() request: FastifyRequest, @Param("sessionId") sessionId: string) {
    const { session, durationSeconds, terms } = await this.loadOwnSession(request, sessionId);
    const coverage = await this.sessions.coverageFor(session.id);
    const plan = questionPlanFor(session.id, terms, this.checkpointSecret);

    return {
      session,
      durationSeconds,
      // The same schedule `complete` judges against, so the player never guesses it.
      questionsExpected: plan.schedule.length,
      questionPlacement: plan.placement,
      questionsAnswered: session.questionsAsked,
      coverage: mergeCoverage(coverage),
      coveredSeconds: coveredSeconds(coverage),
      fraction: coverageFraction(coverage, durationSeconds),
      gaps: uncoveredGaps(coverage, durationSeconds),
    };
  }

  @Authorize({ kind: "campaign_view", action: "earn" })
  @NotValueMoving(
    "Records watched seconds. Moves no value: a replayed span merges into coverage already held, and completion is decided separately by reading that coverage.",
  )
  @RateLimit({ routeId: "watch.progress", identity: { max: 120, windowSeconds: 60 } })
  @Post(":sessionId/progress")
  async progress(
    @Req() request: FastifyRequest,
    @Param("sessionId") sessionId: string,
    @Body() body: unknown,
  ) {
    const parsed = progressBody.safeParse(body);
    if (!parsed.success) {
      throw new BadRequestException(
        "A progress report needs fromSeconds, toSeconds and reportedAt.",
      );
    }

    const { session, durationSeconds, terms } = await this.loadOwnSession(request, sessionId);
    // EW-19: a paused or ended campaign stays resumable/readable so nobody
    // mid-watch is stranded (loadOwnSession still finds it), but it must
    // not accept new progress once it can no longer pay out.
    if (!(await this.campaigns.isLive(session.campaignId))) {
      throw new ForbiddenException("This campaign is no longer running.");
    }
    const now = new Date();
    const span = { fromSeconds: parsed.data.fromSeconds, toSeconds: parsed.data.toSeconds };
    // A completed, paid per_question session may be watched again: the
    // rewatch the retry gate asks for after failed retries. Its spans are
    // judged on their own, from the last retry on (retry/rewatch.ts).
    const rewatchSince = retriesApply(session, terms)
      ? await this.retries.rewatchSince(session)
      : null;
    const outcome =
      rewatchSince === null
        ? await this.sessions.recordProgress(sessionId, span, durationSeconds, now)
        : await this.sessions.recordRewatchProgress(
            sessionId,
            span,
            durationSeconds,
            rewatchSince,
            now,
          );

    switch (outcome.kind) {
      case "missing":
        throw new NotFoundException("No such watch session.");
      case "not_active":
        throw new ForbiddenException(`This session is ${outcome.state}.`);
      case "refused":
        throw new BadRequestException(describeRefusal(outcome.reason));
      case "accepted":
        return {
          accepted: true,
          coveredSeconds: coveredSeconds(outcome.coverage),
          fraction: coverageFraction(outcome.coverage, durationSeconds),
        };
    }
  }

  @Authorize({ kind: "campaign_view", action: "watch_rewarded" })
  @Idempotent({ retentionMs: SESSION_START_RETENTION_MS })
  @Post(":sessionId/complete")
  async complete(@Req() request: FastifyRequest, @Param("sessionId") sessionId: string) {
    const { session, durationSeconds, terms } = await this.loadOwnSession(request, sessionId);

    // Owner decision 2026-12-04: a paid per_question session answers again
    // with its score and where its retries stand (the player's "watch
    // again" claims the same session after a rewatch), never a second grant.
    if (retriesApply(session, terms)) {
      return this.completedPerQuestion(session, terms, new Date());
    }
    const coverage = await this.sessions.coverageFor(session.id);
    const owed = questionPlanFor(session.id, terms, this.checkpointSecret).schedule.length;

    // 10.7.f: a session already `completed` but never `granted` is one whose
    // grant call threw or was refused after the state change committed. Retrying
    // it is safe (the grant key is per session, so the ledger replays rather than
    // pays twice) and it skips the coverage judgement, which already passed.
    const retryingGrant = session.state === "completed" && !session.granted && !session.nonEarning;
    let now = new Date();
    if (retryingGrant) {
      now = session.completedAt === null ? now : new Date(session.completedAt);
    } else {
      const verdict = judgeCompletion({
        session,
        coverage,
        durationSeconds,
        questionsAnswered: session.questionsAsked >= owed,
        campaignIsLive: await this.campaigns.isLive(session.campaignId),
      });
      if (verdict !== "earned") {
        throw new ForbiddenException(describeCompletionRefusal(verdict));
      }

      const matched = await this.sessions.markCompleted(session.id, now);
      if (!matched) {
        // Two concurrent completions raced this session; the OTHER one won.
        // Never a second grant from here.
        throw new ConflictException({
          code: "already_completing",
          message: "This session is already being completed by another request.",
        });
      }
    }

    if (session.nonEarning) {
      return {
        completed: true,
        granted: false,
        reason: session.nonEarningReason,
        pendingPoints: 0,
      };
    }

    const profile = await this.profiles.findByUserId(session.userId);
    if (profile === null) {
      throw new ForbiddenException("No account profile found for this session.");
    }
    // F126 again at the grant: a session that started earning before the
    // check was switched on pays nothing.
    const identityVerdict = await this.identityCheck.verdictFor(session.userId, profile.region);
    if (!identityVerdict.mayEarn) {
      if (session.holdId !== null) {
        const released = await this.ledger.release(session.holdId);
        if (released.isErr()) this.logger.warn(`hold release failed: ${released.error.code}`);
      }
      // 5.9.f: say what is missing, so a verified person on a disposable
      // address is not asked to verify an email again.
      return {
        completed: true,
        granted: false,
        reason: IDENTITY_CHECK_REQUIRED,
        pendingPoints: 0,
        missing: [...identityVerdict.missing],
      };
    }

    // Owner 2026-12-07: the profile-level uplift frozen at the session's start; the
    // ledger recomputes the same number from the signed bps and refuses any other.
    const upliftBps = await this.extras.upliftOf(session.id);
    const points = applyUplift(
      pointsForCompletion(
        {
          rewardPoints: terms.rewardPoints,
          accuracyBonusPoints: terms.accuracyBonusPoints,
          scoringRule: terms.scoringRule,
        },
        session.questionsAsked,
        session.questionsCorrect,
      ),
      upliftBps,
    );
    const attestation = signRewardAttestation(this.attestationSecret, {
      sessionId: session.id,
      userId: session.userId,
      campaignId: session.campaignId,
      termsVersion: session.termsVersion,
      completedAt: now,
      asked: session.questionsAsked,
      correct: session.questionsCorrect,
      upliftBps,
    });

    // docs/16 AA7: the ledger records the billed format on the grant itself.
    const rewarded = await this.campaigns.findVisibleById(session.campaignId);
    const format = adFormatOf(rewarded ?? {});
    const reportFormat = reportFormatOf(format, rewarded?.kind ?? "long_form");
    const granted = await this.ledger.grantReward({
      campaignId: session.campaignId,
      userId: session.userId,
      region: profile.region,
      points: toPoints(points),
      trustTier: clampTrustTier(profile.trustTier),
      idempotencyKey: `watch-grant:${session.id}`,
      ...(session.holdId === null ? {} : { holdId: session.holdId }),
      attestation,
      // 11.5.i: the real per-question timing signal, accumulated by
      // question-answer.repository.ts across this session's answers —
      // never a placeholder `false`.
      timingSuspicious: session.timingSuspicious,
      adFormat: reportFormat,
    });

    if (granted.isErr()) {
      // The coverage transition already committed — a completed, non-void
      // session that simply never got paid, with the reason recorded for
      // whoever investigates. Rolling the state back would let a second
      // `complete` re-attempt `judgeCompletion` against a session already
      // marked terminal, which is a bigger correctness risk than a stuck
      // grant is.
      return {
        completed: true,
        granted: false,
        reason: describeLedgerRefusal(granted.error),
        pendingPoints: 0,
      };
    }

    // Attempt 1 before `granted`: a crash between the two replays both.
    await this.retrySubmission.afterFirstGrant({
      session,
      terms,
      region: profile.region,
      completedAt: now,
      paidPoints: granted.value.points,
    });
    await this.sessions.markGranted(session.id);
    await this.participation.completeForSession(session.id);
    // docs/16 Y: only a video is delivered as HLS segments, so only a video has a delivery log to cross-check.
    const deliveryCoverageVerdict =
      format === "video" ? await this.delivery.deliveryCoverage(session.id) : "unknown";
    if (deliveryCoverageVerdict === "gap_detected") {
      // 11.5.f: never gates or delays the grant above (delivery-coverage.ts's
      // own header) — this is evidence recorded AFTER the fact, for whoever
      // reviews fraud later. Usually reads "unknown" at this point in
      // practice (the log ingests on its own 5-minute cycle, 10.4.c), so a
      // real gap surfacing here is itself notable.
      this.logger.warn(`delivery coverage gap — session=${session.id}, flagged for review`);
      await this.sessions.flagDeliveryGap(session.id, now);
    }

    // 5.5.d's hook: fired only for a genuinely earning, granted completion
    // — never for a non-earning one (see watch-completion-hook.ts's own
    // header for why, and for how to bind a real listener).
    await this.completionHook.onWatchCompleted({
      userId: session.userId,
      campaignId: session.campaignId,
      sessionId: session.id,
      completedAt: now,
      region: profile.region,
      format: reportFormat,
    });

    const retryFields =
      terms.scoringRule === "per_question"
        ? await this.retryFields(
            { ...session, state: "completed", granted: true, completedAt: now.toISOString() },
            terms,
            profile.region,
            now,
          )
        : null;
    return {
      completed: true,
      granted: true,
      format: reportFormat,
      pendingPoints: granted.value.points,
      unlockAt: granted.value.unlockAt,
      deliveryCoverage: deliveryCoverageVerdict,
      ...(retryFields === null
        ? {}
        : { firstAttempt: retryFields.firstAttempt, retry: retryFields.retry }),
    };
  }

  /** `complete` again on a paid per_question session: what attempt 1 paid, and the retry status now. */
  private async completedPerQuestion(session: WatchSession, terms: CampaignTerms, now: Date) {
    const profile = await this.profiles.findByUserId(session.userId);
    if (profile === null) {
      throw new ForbiddenException("No account profile found for this session.");
    }
    const fields = await this.retryFields(session, terms, profile.region, now);
    return {
      completed: true,
      granted: true,
      pendingPoints: fields.firstPaidPoints,
      firstAttempt: fields.firstAttempt,
      retry: fields.retry,
    };
  }

  private async retryFields(
    session: WatchSession,
    terms: CampaignTerms,
    region: Region,
    now: Date,
  ): Promise<{
    firstAttempt: { asked: number; correct: number };
    retry: QuizRetryStatus;
    firstPaidPoints: number;
  }> {
    const attempts = await this.retries.closeExpired(session.id, now);
    const first = attempts.find((attempt) => attempt.attemptNo === 1);
    return {
      firstAttempt: {
        asked: first?.asked ?? session.questionsAsked,
        correct: first?.correct ?? session.questionsCorrect,
      },
      retry: await this.retries.statusFrom(session, terms, region, attempts, now),
      firstPaidPoints: first?.paidPoints ?? 0,
    };
  }

  /**
   * Loads a session that belongs to the caller, with the duration from the
   * FROZEN terms version it entered under (EW-20) — never the campaign's
   * current config, which an advertiser may have edited since.
   */
  private async loadOwnSession(
    request: FastifyRequest,
    sessionId: string,
  ): Promise<{ session: WatchSession; durationSeconds: number; terms: CampaignTerms }> {
    const session = await this.sessions.findById(sessionId);
    if (session === null || session.userId !== (await this.principals.resolve(request)).id) {
      throw new NotFoundException("No such watch session.");
    }

    const campaign = await this.campaigns.findVisibleById(session.campaignId);
    if (campaign === null) {
      throw new NotFoundException("The campaign for this session is no longer available.");
    }
    const terms = await this.campaigns.termsVersionDetails(
      session.campaignId,
      session.termsVersion,
    );
    if (terms === null) {
      throw new NotFoundException("This session's terms version no longer exists.");
    }
    return { session, durationSeconds: terms.durationSeconds, terms };
  }
}
