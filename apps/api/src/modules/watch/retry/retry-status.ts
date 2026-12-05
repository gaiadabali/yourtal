import {
  judgeRetry,
  retryWindowEndsAt,
  type QuizRetryPolicy,
  type QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";
import { questionShare } from "@yourtal/contracts/watch/reward-for-completion";
import type { QuizAttemptRow } from "./quiz-attempt.repository";

/**
 * The best score the ledger has PAID for: the first attempt, and any retry
 * whose top-up was granted. A refused top-up does not count, so the viewer
 * can still earn that score on a later retry.
 */
export function bestPaidCorrect(attempts: readonly QuizAttemptRow[]): number {
  let best = 0;
  for (const attempt of attempts) {
    const paid = attempt.attemptNo === 1 || attempt.topUpState === "granted";
    if (paid && attempt.correct !== null) best = Math.max(best, attempt.correct);
  }
  return best;
}

export interface RetryStatusInput {
  readonly sessionId: string;
  readonly rewardPoints: number;
  readonly questionCount: number;
  readonly firstCompletedAt: Date;
  readonly attempts: readonly QuizAttemptRow[];
  readonly policy: QuizRetryPolicy | null;
  readonly retriesLast24h: number;
  readonly lastRewatchAt: Date | null;
  readonly campaignLive: boolean;
  readonly now: Date;
}

/** What GET .../retries answers, and what complete and submit return beside their own result. */
export function retryStatusFor(input: RetryStatusInput): QuizRetryStatus {
  const first = input.attempts.find((attempt) => attempt.attemptNo === 1);
  const retries = input.attempts
    .filter((attempt) => attempt.kind === "retry")
    .sort((a, b) => a.attemptNo - b.attemptNo);
  const best = bestPaidCorrect(input.attempts);
  const eligibility = judgeRetry(
    input.policy,
    {
      questionCount: input.questionCount,
      firstCompletedAt: input.firstCompletedAt,
      bestCorrect: best,
      retries: retries.map((retry) => ({
        startedAt: retry.startedAt,
        submittedAt: retry.submittedAt,
        correct: retry.correct,
      })),
      retriesLast24h: input.retriesLast24h,
      lastRewatchAt: input.lastRewatchAt,
      campaignLive: input.campaignLive,
    },
    input.now,
  );
  return {
    sessionId: input.sessionId,
    questionCount: input.questionCount,
    firstCorrect: first?.correct ?? 0,
    bestCorrect: best,
    earnedPoints: questionShare(input.rewardPoints, input.questionCount, best),
    maxPoints: input.rewardPoints,
    retriesTaken: retries.length,
    windowEndsAt:
      input.policy === null
        ? null
        : retryWindowEndsAt(input.policy, input.firstCompletedAt).toISOString(),
    eligibility,
  };
}
