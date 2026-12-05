import { randomUUID } from "node:crypto";
import { ConflictException, Inject, Injectable, NotFoundException } from "@nestjs/common";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import type { Region } from "@yourtal/contracts/region";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import { CHECKPOINT_ANSWER_TIMER_MS } from "@yourtal/contracts/watch/checkpoint-token";
import {
  retryAttemptTtlMs,
  type QuizRetryStarted,
  type QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";
import { CAMPAIGN_REPOSITORY } from "../../campaign/persistence/campaign.repository";
import type { CampaignRepository } from "../../campaign/persistence/campaign.repository";
import { CHECKPOINT_SECRET } from "../checkpoint/checkpoint.service";
import { WATCH_SESSION_REPOSITORY } from "../persistence/drizzle-watch-session.repository";
import type { WatchSessionRepository } from "../persistence/drizzle-watch-session.repository";
import { QUESTION_BANK_REPOSITORY } from "../question/question-bank.repository";
import type { QuestionBankRepository } from "../question/question-bank.repository";
import { pickQuestionForCheckpoint } from "../question/question-for-checkpoint";
import { questionPlanFor } from "../question-plan";
import { QUIZ_ATTEMPT_REPOSITORY } from "./quiz-attempt.repository";
import type { QuizAttemptRepository, QuizAttemptRow } from "./quiz-attempt.repository";
import { chooseRetryQuestions, presentForAttempt } from "./retry-questions";
import { retryStatusFor } from "./retry-status";
import { RetryReserve } from "./retry-reserve";
import { lastFullRewatchAt, rewatchWindowStart } from "./rewatch";

const DAY_MS = 24 * 60 * 60 * 1_000;

/** Retries exist only on a completed, paid `per_question` session. */
export function retriesApply(session: WatchSession, terms: CampaignTerms): boolean {
  return (
    terms.scoringRule === "per_question" &&
    session.state === "completed" &&
    session.granted &&
    !session.nonEarning
  );
}

/**
 * Best-score retries on a completed session (owner decision 2026-12-04):
 * where a viewer stands, and opening an attempt. Scoring and paying a
 * submitted attempt is `RetrySubmission`'s.
 */
@Injectable()
export class QuizRetryService {
  constructor(
    @Inject(QUIZ_ATTEMPT_REPOSITORY) private readonly attempts: QuizAttemptRepository,
    @Inject(WATCH_SESSION_REPOSITORY) private readonly sessions: WatchSessionRepository,
    @Inject(CAMPAIGN_REPOSITORY) private readonly campaigns: CampaignRepository,
    @Inject(QUESTION_BANK_REPOSITORY) private readonly bank: QuestionBankRepository,
    @Inject(CHECKPOINT_SECRET) private readonly secret: string,
    private readonly reserve: RetryReserve,
  ) {}

  async status(
    session: WatchSession,
    terms: CampaignTerms,
    region: Region,
    now: Date,
  ): Promise<QuizRetryStatus> {
    const attempts = await this.closeExpired(session.id, now);
    return this.statusFrom(session, terms, region, attempts, now);
  }

  async statusFrom(
    session: WatchSession,
    terms: CampaignTerms,
    region: Region,
    attempts: readonly QuizAttemptRow[],
    now: Date,
  ): Promise<QuizRetryStatus> {
    const firstCompletedAt = session.completedAt === null ? now : new Date(session.completedAt);
    const [policy, retriesLast24h, coverage, campaignLive] = await Promise.all([
      this.reserve.policyFor(region),
      this.attempts.retriesStartedSince(session.userId, new Date(now.getTime() - DAY_MS)),
      this.sessions.coverageRowsFor(session.id),
      this.campaigns.isLive(session.campaignId),
    ]);
    return retryStatusFor({
      sessionId: session.id,
      rewardPoints: terms.rewardPoints,
      questionCount: terms.questionCount,
      firstCompletedAt,
      attempts,
      policy,
      retriesLast24h,
      lastRewatchAt: lastFullRewatchAt(
        coverage,
        boundariesOf(firstCompletedAt, attempts),
        terms.durationSeconds,
      ),
      campaignLive,
      now,
    });
  }

  /** Where a rewatch now in progress began, for the progress route. */
  async rewatchSince(session: WatchSession): Promise<Date | null> {
    if (session.completedAt === null) return null;
    const attempts = await this.attempts.listForSession(session.id);
    return rewatchWindowStart(boundariesOf(new Date(session.completedAt), attempts));
  }

  /** Opens a retry, or hands back the one still open. Refusals are 409 with the status. */
  async start(
    session: WatchSession,
    terms: CampaignTerms,
    region: Region,
    now: Date,
  ): Promise<QuizRetryStarted> {
    let attempts = await this.closeExpired(session.id, now);
    const open = attempts.find(
      (attempt) => attempt.kind === "retry" && attempt.submittedAt === null,
    );
    if (open !== undefined) return this.present(open);

    const status = await this.statusFrom(session, terms, region, attempts, now);
    if (status.eligibility.kind !== "allowed") {
      throw new ConflictException({
        code: "retry_not_allowed",
        message: "A retry cannot start right now.",
        status,
      });
    }

    const bank = await this.bank.askableBank(session.campaignId);
    const attemptId = randomUUID();
    const questions = chooseRetryQuestions(
      bank,
      this.seenQuestionIds(session, terms, bank, attempts),
      attemptId,
      terms.questionCount,
      this.secret,
    );
    if (questions.length < terms.questionCount) {
      throw new ConflictException({
        code: "retry_unavailable",
        message: "This campaign cannot be retried right now.",
      });
    }
    const opened = await this.attempts.openRetry({
      id: attemptId,
      sessionId: session.id,
      userId: session.userId,
      campaignId: session.campaignId,
      termsVersion: session.termsVersion,
      attemptNo: Math.max(...attempts.map((attempt) => attempt.attemptNo), 1) + 1,
      questionIds: questions.map((question) => question.id),
      startedAt: now,
      expiresAt: new Date(
        now.getTime() + retryAttemptTtlMs(terms.questionCount, CHECKPOINT_ANSWER_TIMER_MS),
      ),
    });
    attempts = await this.attempts.listForSession(session.id);
    const live = attempts.find((attempt) =>
      opened ? attempt.id === attemptId : attempt.kind === "retry" && attempt.submittedAt === null,
    );
    if (live === undefined) {
      throw new ConflictException({
        code: "retry_not_allowed",
        message: "Another retry started at the same moment. Try again.",
      });
    }
    return this.present(live);
  }

  /** Closes an open retry that ran out (a score of 0), then answers every attempt. */
  async closeExpired(sessionId: string, now: Date): Promise<QuizAttemptRow[]> {
    const attempts = await this.attempts.listForSession(sessionId);
    const expired = attempts.filter(
      (attempt) =>
        attempt.kind === "retry" &&
        attempt.submittedAt === null &&
        attempt.expiresAt !== null &&
        attempt.expiresAt <= now,
    );
    if (expired.length === 0) return attempts;
    for (const attempt of expired) {
      await this.attempts.closeAbandoned(attempt.id, attempt.expiresAt ?? now);
    }
    return this.attempts.listForSession(sessionId);
  }

  private async present(attempt: QuizAttemptRow): Promise<QuizRetryStarted> {
    const bank = await this.bank.askableBank(attempt.campaignId);
    const byId = new Map(bank.map((question) => [question.id, question]));
    const questions = attempt.questionIds.flatMap((id) => {
      const question = byId.get(id);
      return question === undefined ? [] : [presentForAttempt(question, attempt.id, this.secret)];
    });
    if (questions.length === 0 || attempt.expiresAt === null) {
      throw new NotFoundException("This retry's questions are no longer available.");
    }
    return {
      attemptId: attempt.id,
      attemptNo: attempt.attemptNo,
      questions,
      expiresAt: attempt.expiresAt.toISOString(),
      answerTimerMs: CHECKPOINT_ANSWER_TIMER_MS,
    };
  }

  /** The questions this viewer has already been shown on this session: attempt 1's, then every retry's. */
  private seenQuestionIds(
    session: WatchSession,
    terms: CampaignTerms,
    bank: Parameters<typeof pickQuestionForCheckpoint>[0],
    attempts: readonly QuizAttemptRow[],
  ): Set<string> {
    const seen = new Set<string>(attempts.flatMap((attempt) => attempt.questionIds));
    const { schedule } = questionPlanFor(session.id, terms, this.secret);
    for (let index = 0; index < Math.min(session.questionsAsked, schedule.length); index += 1) {
      const question = pickQuestionForCheckpoint(bank, session.id, schedule, index, this.secret);
      if (question !== null) seen.add(question.id);
    }
    return seen;
  }
}

/** The first completion, then each closed retry: the edges a rewatch must fall between. */
export function boundariesOf(firstCompletedAt: Date, attempts: readonly QuizAttemptRow[]): Date[] {
  return [
    firstCompletedAt,
    ...attempts.flatMap((attempt) =>
      attempt.kind === "retry" && attempt.submittedAt !== null ? [attempt.submittedAt] : [],
    ),
  ];
}

/** Guards every retry route: a 404 for a session retries do not apply to. */
export function assertRetriesApply(session: WatchSession, terms: CampaignTerms): void {
  if (!retriesApply(session, terms)) {
    throw new NotFoundException("This session has no questions to retry.");
  }
}
