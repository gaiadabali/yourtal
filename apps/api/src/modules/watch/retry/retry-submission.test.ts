import { randomUUID } from "node:crypto";
import { ConflictException } from "@nestjs/common";
import { beforeEach, describe, expect, it } from "vitest";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import type { Question } from "@yourtal/contracts/question/question";
import type { WatchSession } from "@yourtal/contracts/watch/session";
import {
  quizRetryResultSchema,
  type QuizRetryStarted,
  type QuizRetryStatus,
} from "@yourtal/contracts/watch/quiz-retry";
import type { LedgerInternalClient } from "../../../shared/ledger-client/ledger-internal-client";
import type { CampaignRepository } from "../../campaign/persistence/campaign.repository";
import type { WatchSessionRepository } from "../persistence/drizzle-watch-session.repository";
import type { RecordedCoverage } from "./rewatch";
import { QuizRetryService } from "./quiz-retry.service";
import { RetryReserve } from "./retry-reserve";
import { RetrySubmission } from "./retry-submission";
import {
  InMemoryQuizAttempts,
  InMemoryTopUpLedger,
  multipleChoice,
} from "./testing/in-memory-retry";

/**
 * Retries end to end over in-memory stores (no database): the money rules a
 * viewer can reach through the three retry routes.
 */
const secret = "test-checkpoint-secret-not-a-real-one";
const userId = "00000000-0000-4000-8000-0000000b0001";
const campaignId = "00000000-0000-4000-8000-0000000c0001";
const completedAt = new Date("2026-12-04T10:00:00.000Z");
const terms: CampaignTerms = {
  campaignId,
  version: 2,
  rewardPoints: 100,
  questionCount: 5,
  scoringRule: "per_question",
  durationSeconds: 60,
  accuracyBonusPoints: 0,
} as CampaignTerms;
const payee = { region: "AU" as const, trustTier: 3 };
const later = (seconds: number) => new Date(completedAt.getTime() + seconds * 1_000);

let attempts: InMemoryQuizAttempts;
let ledger: InMemoryTopUpLedger;
let coverage: RecordedCoverage[];
let bank: Question[];
let session: WatchSession;
let retries: QuizRetryService;
let submission: RetrySubmission;
let delivered: { correct: number; asked: number }[];
let cashMinorPaid = 0;

beforeEach(async () => {
  attempts = new InMemoryQuizAttempts();
  ledger = new InMemoryTopUpLedger();
  coverage = [];
  bank = Array.from({ length: 20 }, (_, index) => multipleChoice(campaignId, index));
  session = {
    id: randomUUID(),
    userId,
    campaignId,
    termsVersion: 2,
    state: "completed",
    startedAt: "2026-12-04T09:58:00.000Z",
    lastProgressAt: "2026-12-04T09:59:00.000Z",
    completedAt: completedAt.toISOString(),
    nonEarning: false,
    nonEarningReason: null,
    holdId: "hold-session",
    granted: true,
    questionsAsked: 5,
    questionsCorrect: 2,
    timingSuspicious: false,
  };
  const campaigns = {
    isLive: () => Promise.resolve(true),
    rewardConfigFor: () => Promise.resolve({ allocationId: "alloc-1" }),
  } as unknown as CampaignRepository;
  const sessions = {
    coverageRowsFor: () => Promise.resolve(coverage),
  } as unknown as WatchSessionRepository;
  const questions = { askableBank: () => Promise.resolve(bank) };
  const client = ledger as unknown as LedgerInternalClient;
  const reserve = new RetryReserve(attempts, campaigns, client);
  retries = new QuizRetryService(attempts, sessions, campaigns, questions, secret, reserve);
  submission = new RetrySubmission(
    attempts,
    questions,
    client,
    { verdictFor: () => Promise.resolve({ mayEarn: true }) },
    "test-only-reward-attestation-secret-32",
    retries,
    reserve,
    {
      deliverSafely: (request) => {
        delivered.push({ correct: request.correct, asked: request.asked });
        return Promise.resolve(cashMinorPaid > 0 ? { cashMinor: cashMinorPaid, items: [] } : null);
      },
      heldItems: () => Promise.resolve([]),
    },
  );
  delivered = [];
  cashMinorPaid = 0;
  // The first grant paid share(2 of 5) = 40 of 100 and opened the running total.
  ledger.open(userId, campaignId, { max: 100, questionCount: 5, paid: 40, best: 2 });
  await submission.afterFirstGrant({ session, terms, region: "AU", completedAt, paidPoints: 40 });
});

function answers(started: QuizRetryStarted, correct: number) {
  return {
    answers: started.questions.map((presented, index) => {
      const question = bank.find((q) => q.id === presented.id);
      if (question?.type !== "multiple_choice") throw new Error("not in the bank");
      const wrong = question.options.find((option) => option.id !== question.correctOptionId);
      return {
        questionId: question.id,
        selectedOptionId: index < correct ? question.correctOptionId : wrong?.id,
      };
    }),
  };
}

async function retry(correct: number, at: Date) {
  const started = await retries.start(session, terms, "AU", at);
  return submission.submit(session, terms, payee, started.attemptId, answers(started, correct), at);
}

async function refusal(at: Date): Promise<QuizRetryStatus["eligibility"]> {
  try {
    await retries.start(session, terms, "AU", at);
  } catch (error) {
    if (error instanceof ConflictException) {
      const body = error.getResponse() as { status: QuizRetryStatus };
      return body.status.eligibility;
    }
    throw error;
  }
  throw new Error("the retry started");
}

describe("the first attempt", () => {
  it("records attempt 1 and holds the unpaid remainder for the retry window", async () => {
    const [first] = await attempts.listForSession(session.id);
    expect(first).toMatchObject({ attemptNo: 1, kind: "in_content", asked: 5, correct: 2 });
    expect(ledger.holds).toEqual([
      expect.objectContaining({
        points: 60,
        sagaId: `watch-retry-reserve:${session.id}:1`,
        ttlSeconds: 7 * 24 * 3600,
        campaignId,
      }),
    ]);
  });
});

describe("a retry", () => {
  it("tops up only the difference over the best score, from the reserve, then re-holds the rest", async () => {
    const result = await retry(4, later(60));
    expect(result).toMatchObject({ correct: 4, bestCorrect: 4, toppedUpPoints: 40 });
    expect(ledger.topUpCalls[0]).toMatchObject({
      idempotencyKey: `watch-topup:${ledger.topUpCalls[0]?.attestation.attemptId ?? ""}`,
      holdId: `hold:watch-retry-reserve:${session.id}:1`,
    });
    expect(ledger.holds.at(-1)).toMatchObject({
      points: 20,
      sagaId: `watch-retry-reserve:${session.id}:2`,
    });
    expect(result.status).toMatchObject({ earnedPoints: 80, maxPoints: 100, retriesTaken: 1 });
  });

  it("that does not beat the best pays nothing and asks the ledger nothing", async () => {
    await retry(4, later(60));
    const lower = await retry(3, later(120));
    expect(lower).toMatchObject({ correct: 3, bestCorrect: 4, toppedUpPoints: 0 });
    expect(ledger.topUpCalls).toHaveLength(1);
  });

  it("never pays more than the reward over any run of retries", async () => {
    await retry(3, later(60));
    await retry(5, later(120));
    await retry(5, later(400)).catch(() => null);
    expect(ledger.earnings.get(`${userId}:${campaignId}`)).toMatchObject({ paid: 100, best: 5 });
  });

  it("submitted twice, even at once, is scored once and paid once", async () => {
    const at = later(60);
    const started = await retries.start(session, terms, "AU", at);
    const body = answers(started, 5);
    const [one, two] = await Promise.all([
      submission.submit(session, terms, payee, started.attemptId, body, at),
      submission.submit(session, terms, payee, started.attemptId, body, at),
    ]);
    const again = await submission.submit(session, terms, payee, started.attemptId, body, at);
    expect(ledger.earnings.get(`${userId}:${campaignId}`)).toMatchObject({ paid: 100, best: 5 });
    expect(new Set([one.toppedUpPoints, two.toppedUpPoints, again.toppedUpPoints])).toEqual(
      new Set([60]),
    );
    expect(attempts.responses).toHaveLength(5);
  });

  it("answers with the score only, never which answers were right", async () => {
    const started = await retries.start(session, terms, "AU", later(60));
    const result = await submission.submit(
      session,
      terms,
      payee,
      started.attemptId,
      answers(started, 3),
      later(60),
    );
    expect(Object.keys(result).sort()).toEqual(Object.keys(quizRetryResultSchema.shape).sort());
    const wire = JSON.stringify(result);
    for (const question of bank) {
      expect(wire).not.toContain(question.id);
      if (question.type === "multiple_choice") expect(wire).not.toContain(question.correctOptionId);
    }
    expect(wire).not.toMatch(/wasCorrect|correctOptionId|correctAnswer/);
  });

  it("whose top-up the ledger refuses keeps the earlier best, and says why", async () => {
    ledger.refuseWith = "velocity_capped";
    const result = await retry(5, later(60));
    expect(result).toMatchObject({ correct: 5, bestCorrect: 2, toppedUpPoints: 0 });
    expect(result.topUpRefusal).toMatch(/earning limit/);
    expect(result.status.eligibility.kind).toBe("allowed");
  });

  it("left to run out closes as a score of 0", async () => {
    const started = await retries.start(session, terms, "AU", later(60));
    const status = await retries.status(session, terms, "AU", later(60 + 10 * 60));
    expect(status.retriesTaken).toBe(1);
    const [, closed] = await attempts.listForSession(session.id);
    expect(closed).toMatchObject({ id: started.attemptId, abandoned: true, correct: 0 });
  });

  it("asks fresh questions first, and the open attempt is handed back unchanged", async () => {
    const first = await retries.start(session, terms, "AU", later(60));
    const again = await retries.start(session, terms, "AU", later(61));
    expect(again).toEqual(first);
    expect(first.questions).toHaveLength(5);
  });
});

describe("the reward basket (docs/16 AA1)", () => {
  it("is delivered for attempt 1 and again for each scored retry, with that retry's score", async () => {
    expect(delivered).toEqual([{ asked: 5, correct: 2 }]);
    await retry(4, later(60));
    expect(delivered).toEqual([
      { asked: 5, correct: 2 },
      { asked: 5, correct: 4 },
    ]);
  });
});

describe("the cash the first grant paid", () => {
  const first = () =>
    submission.afterFirstGrant({ session, terms, region: "AU", completedAt, paidPoints: 40 });

  it("is answered in the region's currency so the earn moment can name it", async () => {
    cashMinorPaid = 250;
    expect(await first()).toEqual({ amountMinor: 250, currency: "AUD" });
  });

  it("is null when the basket paid no cash", async () => {
    expect(await first()).toBeNull();
  });
});

describe("the retry controls", () => {
  it("cool down from the third retry on", async () => {
    await retry(2, later(60));
    await retry(2, later(61));
    expect(await refusal(later(62))).toEqual({
      kind: "cooling_down",
      retryAt: later(61 + 30).toISOString(),
    });
  });

  it("stop at the daily cap across campaigns", async () => {
    attempts.retriesElsewhere = 30;
    expect(await refusal(later(60))).toEqual({ kind: "daily_cap" });
  });

  it("ask for a full rewatch of the same session after three failed retries", async () => {
    await retry(2, later(60));
    await retry(2, later(120));
    await retry(2, later(300));
    expect(await refusal(later(2_000))).toEqual({ kind: "rewatch_required" });
    coverage.push(
      { fromSecond: 0, toSecond: 30, recordedAt: later(2_100) },
      { fromSecond: 30, toSecond: 60, recordedAt: later(2_130) },
    );
    const status = await retries.status(session, terms, "AU", later(2_200));
    expect(status.eligibility).toEqual({ kind: "allowed" });
  });

  it("are off, and hold nothing, when the region has no valid policy", async () => {
    ledger.policy = undefined;
    const status = await retries.status(session, terms, "AU", later(60));
    expect(status).toMatchObject({ eligibility: { kind: "disabled" }, windowEndsAt: null });
  });

  it("close with the window", async () => {
    expect(await refusal(later(7 * 24 * 3600 + 1))).toEqual({ kind: "window_closed" });
  });
});
