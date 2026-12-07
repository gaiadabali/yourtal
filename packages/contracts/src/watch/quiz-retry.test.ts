import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUIZ_RETRY_POLICY,
  judgeRetry,
  parseQuizRetryPolicy,
  quizRetryResultSchema,
  retryWindowEndsAt,
} from "./quiz-retry";
import type { RetryAttemptFact, RetryFacts } from "./quiz-retry";

const completedAt = new Date("2026-12-04T00:00:00Z");
const at = (seconds: number) => new Date(completedAt.getTime() + seconds * 1_000);

function facts(overrides: Partial<RetryFacts> = {}): RetryFacts {
  return {
    questionCount: 5,
    firstCompletedAt: completedAt,
    bestCorrect: 2,
    retries: [],
    retriesLast24h: 0,
    lastRewatchAt: null,
    campaignLive: true,
    ...overrides,
  };
}

const failed = (submittedSeconds: number, correct = 1): RetryAttemptFact => ({
  startedAt: at(submittedSeconds - 20),
  submittedAt: at(submittedSeconds),
  correct,
});

describe("judgeRetry", () => {
  it("allows the first two retries back to back, then waits 30 s, 2 min and 10 min", () => {
    const policy = DEFAULT_QUIZ_RETRY_POLICY;
    expect(judgeRetry(policy, facts(), at(60))).toEqual({ kind: "allowed" });
    expect(judgeRetry(policy, facts({ retries: [failed(100)] }), at(100))).toEqual({
      kind: "allowed",
    });
    const two = [failed(100), failed(130)];
    expect(judgeRetry(policy, facts({ retries: two }), at(140))).toEqual({
      kind: "cooling_down",
      retryAt: at(160).toISOString(),
    });
    expect(judgeRetry(policy, facts({ retries: two }), at(160)).kind).toBe("allowed");
  });

  it("uses the last cool-down step for every later retry", () => {
    const rewatched = at(10);
    const retries = [failed(100), failed(200), failed(300), failed(1000), failed(2000)];
    const verdict = judgeRetry(
      { ...DEFAULT_QUIZ_RETRY_POLICY, rewatchAfterFailedRetries: 100 },
      facts({ retries, lastRewatchAt: rewatched }),
      at(2100),
    );
    expect(verdict).toEqual({ kind: "cooling_down", retryAt: at(2600).toISOString() });
  });

  it("requires a re-watch after three failed retries, and lets one through after it", () => {
    const retries = [failed(100), failed(200), failed(400)];
    expect(judgeRetry(DEFAULT_QUIZ_RETRY_POLICY, facts({ retries }), at(5000)).kind).toBe(
      "rewatch_required",
    );
    expect(
      judgeRetry(DEFAULT_QUIZ_RETRY_POLICY, facts({ retries, lastRewatchAt: at(4000) }), at(5000))
        .kind,
    ).toBe("allowed");
  });

  it("refuses with the right reason", () => {
    const policy = DEFAULT_QUIZ_RETRY_POLICY;
    expect(judgeRetry(null, facts(), at(1)).kind).toBe("disabled");
    expect(judgeRetry({ ...policy, enabled: false }, facts(), at(1)).kind).toBe("disabled");
    expect(judgeRetry(policy, facts({ bestCorrect: 5 }), at(1)).kind).toBe("already_perfect");
    expect(judgeRetry(policy, facts({ campaignLive: false }), at(1)).kind).toBe(
      "campaign_not_live",
    );
    expect(judgeRetry(policy, facts(), retryWindowEndsAt(policy, completedAt)).kind).toBe(
      "window_closed",
    );
    expect(judgeRetry(policy, facts({ retriesLast24h: 30 }), at(1)).kind).toBe("daily_cap");
    const open = { startedAt: at(1), submittedAt: null, correct: null };
    expect(judgeRetry(policy, facts({ retries: [open] }), at(2)).kind).toBe("attempt_open");
  });
});

describe("parseQuizRetryPolicy", () => {
  it("reads the seeded default and fails closed on anything else", () => {
    expect(parseQuizRetryPolicy(DEFAULT_QUIZ_RETRY_POLICY)).toEqual(DEFAULT_QUIZ_RETRY_POLICY);
    expect(parseQuizRetryPolicy(undefined)).toBeNull();
    expect(parseQuizRetryPolicy({ enabled: true })).toBeNull();
  });
});

describe("quizRetryResultSchema", () => {
  it("has no field that could carry per-question correctness", () => {
    const keys = Object.keys(quizRetryResultSchema.shape);
    expect(keys.some((key) => /wasCorrect|correctOption|perQuestion|answers/i.test(key))).toBe(
      false,
    );
  });
});
