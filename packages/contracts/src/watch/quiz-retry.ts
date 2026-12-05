import * as z from "zod";
import { presentedQuestionSchema } from "../question/presented-question";

/**
 * Best-score retries (owner decision 2026-12-04). After a completed, paid
 * `per_question` session a viewer may answer the questions again, as often
 * as the controls below allow; the reward is the BEST score, and a retry
 * pays only the difference (`topUpPoints`), never twice.
 *
 * Every number is a region setting (`quiz_retry_policy`, two-person
 * approved like every F12 value). A missing or malformed setting means
 * retries are off: this fails closed.
 */
export const quizRetryPolicySchema = z.object({
  enabled: z.boolean(),
  /** How long after the first completion retries stay open, and how long the top-up reserve is held. */
  retryWindowHours: z
    .number()
    .int()
    .min(1)
    .max(24 * 90),
  /**
   * Wait before retry n+1, indexed by retries already taken; the last value
   * repeats. Default 0, 0, 30 s, 2 min, 10 min.
   */
  cooldownSeconds: z
    .array(
      z
        .number()
        .int()
        .min(0)
        .max(7 * 24 * 3600),
    )
    .min(1)
    .max(20),
  /** Retries one person may start in a rolling 24 hours, across all campaigns. */
  dailyRetryCap: z.number().int().min(1).max(1000),
  /** After this many failed retries in a row, the video must be watched again first. */
  rewatchAfterFailedRetries: z.number().int().min(1).max(100),
});
export type QuizRetryPolicy = z.infer<typeof quizRetryPolicySchema>;

export const QUIZ_RETRY_POLICY_SETTING_KEY = "quiz_retry_policy";

/** What the migration seeds for AU and ID. */
export const DEFAULT_QUIZ_RETRY_POLICY: QuizRetryPolicy = {
  enabled: true,
  retryWindowHours: 7 * 24,
  cooldownSeconds: [0, 0, 30, 120, 600],
  dailyRetryCap: 30,
  rewatchAfterFailedRetries: 3,
};

/** Parses the region setting; anything unreadable is "off". */
export function parseQuizRetryPolicy(value: unknown): QuizRetryPolicy | null {
  const parsed = quizRetryPolicySchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

export interface RetryAttemptFact {
  readonly startedAt: Date;
  /** null while open. An expired open attempt is closed as a score of 0 before judging. */
  readonly submittedAt: Date | null;
  readonly correct: number | null;
}

export interface RetryFacts {
  readonly questionCount: number;
  /** When the first (paid) attempt completed: the retry window starts here. */
  readonly firstCompletedAt: Date;
  /** The best score already paid for, first attempt included. */
  readonly bestCorrect: number;
  /** This session's retries, oldest first. */
  readonly retries: readonly RetryAttemptFact[];
  /** Retries this person started in the last 24 hours, across all campaigns. */
  readonly retriesLast24h: number;
  /** When this person last fully re-watched the video, or null. */
  readonly lastRewatchAt: Date | null;
  readonly campaignLive: boolean;
}

export const retryEligibilitySchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("allowed") }),
  z.object({ kind: z.literal("disabled") }),
  z.object({ kind: z.literal("already_perfect") }),
  z.object({ kind: z.literal("campaign_not_live") }),
  z.object({ kind: z.literal("window_closed") }),
  z.object({ kind: z.literal("attempt_open") }),
  z.object({ kind: z.literal("daily_cap") }),
  z.object({ kind: z.literal("rewatch_required") }),
  z.object({ kind: z.literal("cooling_down"), retryAt: z.iso.datetime() }),
]);
export type RetryEligibility = z.infer<typeof retryEligibilitySchema>;

export function retryWindowEndsAt(policy: QuizRetryPolicy, firstCompletedAt: Date): Date {
  return new Date(firstCompletedAt.getTime() + policy.retryWindowHours * 3_600_000);
}

/** Failed retries (below a perfect score) since the last full re-watch. */
export function failedRetriesSinceRewatch(facts: RetryFacts): number {
  return facts.retries.filter(
    (retry) =>
      retry.submittedAt !== null &&
      (retry.correct ?? 0) < facts.questionCount &&
      (facts.lastRewatchAt === null || retry.submittedAt > facts.lastRewatchAt),
  ).length;
}

/** Whether a new retry may start now. Order: the reasons a viewer can do nothing about come first. */
export function judgeRetry(
  policy: QuizRetryPolicy | null,
  facts: RetryFacts,
  now: Date,
): RetryEligibility {
  if (policy === null || !policy.enabled) return { kind: "disabled" };
  if (facts.bestCorrect >= facts.questionCount) return { kind: "already_perfect" };
  if (!facts.campaignLive) return { kind: "campaign_not_live" };
  if (now >= retryWindowEndsAt(policy, facts.firstCompletedAt)) return { kind: "window_closed" };
  if (facts.retries.some((retry) => retry.submittedAt === null)) return { kind: "attempt_open" };
  if (facts.retriesLast24h >= policy.dailyRetryCap) return { kind: "daily_cap" };
  if (failedRetriesSinceRewatch(facts) >= policy.rewatchAfterFailedRetries) {
    return { kind: "rewatch_required" };
  }
  const taken = facts.retries.length;
  const last = facts.retries[taken - 1];
  if (last !== undefined) {
    const steps = policy.cooldownSeconds;
    const wait = steps[Math.min(taken, steps.length - 1)] ?? 0;
    const from = last.submittedAt ?? last.startedAt;
    const retryAt = new Date(from.getTime() + wait * 1_000);
    if (now < retryAt) return { kind: "cooling_down", retryAt: retryAt.toISOString() };
  }
  return { kind: "allowed" };
}

/** Seconds a whole retry may take: the per-question timer for each, plus a little slack. */
export function retryAttemptTtlMs(questionCount: number, perQuestionMs: number): number {
  return questionCount * perQuestionMs + 30_000;
}

// --- HTTP shapes (apps/api's QuizRetryController, apps/web's retry panel) ---

export const quizRetryStatusSchema = z.object({
  sessionId: z.uuid(),
  questionCount: z.number().int().min(1),
  /** The first attempt's score: what a brand's headline accuracy is built from. */
  firstCorrect: z.number().int().min(0),
  bestCorrect: z.number().int().min(0),
  /** Points earned for the questions so far (the share of the best score), and the most they can reach. */
  earnedPoints: z.number().int().min(0),
  maxPoints: z.number().int().min(0),
  retriesTaken: z.number().int().min(0),
  windowEndsAt: z.iso.datetime().nullable(),
  eligibility: retryEligibilitySchema,
});
export type QuizRetryStatus = z.infer<typeof quizRetryStatusSchema>;

export const quizRetryStartedSchema = z.object({
  attemptId: z.uuid(),
  attemptNo: z.number().int().min(2),
  /** Answer-free, options shuffled for this attempt. */
  questions: z.array(presentedQuestionSchema).min(1),
  expiresAt: z.iso.datetime(),
  answerTimerMs: z.number().int().positive(),
});
export type QuizRetryStarted = z.infer<typeof quizRetryStartedSchema>;

export const quizRetryAnswerSchema = z.object({
  questionId: z.uuid(),
  selectedOptionId: z.uuid().optional(),
  answeredBool: z.boolean().optional(),
});
export const quizRetrySubmitSchema = z.object({
  answers: z.array(quizRetryAnswerSchema).max(20),
});
export type QuizRetrySubmit = z.infer<typeof quizRetrySubmitSchema>;

/**
 * The score only, never which answers were right: per-question feedback on
 * a retry would let a few attempts map the answer key (owner decision).
 */
export const quizRetryResultSchema = z.object({
  attemptNo: z.number().int().min(2),
  asked: z.number().int().min(1),
  correct: z.number().int().min(0),
  bestCorrect: z.number().int().min(0),
  /** Points this retry added; 0 when it did not beat the best score, or the top-up was refused. */
  toppedUpPoints: z.number().int().min(0),
  /** Why an improved score was not paid (a cap, the budget); null when nothing was refused. */
  topUpRefusal: z.string().nullable(),
  unlockAt: z.iso.datetime().nullable(),
  status: quizRetryStatusSchema,
});
export type QuizRetryResult = z.infer<typeof quizRetryResultSchema>;
