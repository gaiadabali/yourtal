import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ANSWER_KEY_FIELDS } from "@yourtal/contracts/question/presented-question";
import {
  quizRetryResultSchema,
  quizRetryStartedSchema,
  quizRetryStatusSchema,
} from "@yourtal/contracts/watch/quiz-retry";

/**
 * A retry shows the score only (owner decision 2026-12-04): per-question
 * right or wrong on a retry would let a few tries map the answer key.
 * Proves it at the three places it could leak: the payload shapes, the
 * source that renders them, and the actions that carry them.
 */
const ID = "11111111-1111-4111-8111-111111111111";
const STATUS = {
  sessionId: ID,
  questionCount: 3,
  firstCorrect: 1,
  bestCorrect: 1,
  earnedPoints: 33,
  maxPoints: 100,
  retriesTaken: 1,
  windowEndsAt: null,
  eligibility: { kind: "allowed" },
};

describe("retry payloads carry no per-question correctness", () => {
  it("drops any per-question result a result body might carry", () => {
    const parsed = quizRetryResultSchema.parse({
      attemptNo: 2,
      asked: 3,
      correct: 2,
      bestCorrect: 2,
      toppedUpPoints: 33,
      topUpRefusal: null,
      unlockAt: null,
      status: STATUS,
      perQuestion: [{ questionId: ID, wasCorrect: true }],
      results: [{ questionId: ID, correct: true }],
    });
    expect(Object.keys(parsed).sort()).toEqual(
      [
        "asked",
        "attemptNo",
        "bestCorrect",
        "correct",
        "status",
        "toppedUpPoints",
        "topUpRefusal",
        "unlockAt",
      ].sort(),
    );
    expect(JSON.stringify(parsed)).not.toMatch(/wasCorrect|perQuestion|results/);
  });

  it("drops the answer key from retry questions", () => {
    const parsed = quizRetryStartedSchema.parse({
      attemptId: ID,
      attemptNo: 2,
      expiresAt: "2026-12-05T10:00:00.000Z",
      answerTimerMs: 30_000,
      questions: [
        {
          id: ID,
          campaignId: ID,
          prompt: "True or false?",
          timerSeconds: 30,
          type: "true_false",
          correctAnswer: true,
        },
      ],
    });
    const text = JSON.stringify(parsed);
    for (const field of ANSWER_KEY_FIELDS) expect(text).not.toContain(field);
  });

  it("keeps the status to counts and points", () => {
    expect(
      Object.keys(quizRetryStatusSchema.parse({ ...STATUS, wasCorrect: [true] })).sort(),
    ).toEqual(Object.keys(STATUS).sort());
  });
});

describe("the retry screens never render per-question correctness", () => {
  const FILES = [
    "quiz-retry-section.tsx",
    "quiz-retry-attempt.tsx",
    "quiz-retry-cooldown.tsx",
    "use-quiz-retry.ts",
  ];

  it.each(FILES)("%s names no answer-key or per-answer field", (file) => {
    const text = readFileSync(join(__dirname, file), "utf8");
    for (const field of [...ANSWER_KEY_FIELDS, "wasCorrect", "isCorrect"]) {
      expect(text, `${file} mentions ${field}`).not.toContain(field);
    }
  });

  it("imports the question contract only as a type", () => {
    for (const file of FILES) {
      const lines = readFileSync(join(__dirname, file), "utf8").split("\n");
      const offenders = lines.filter(
        (line) =>
          /from\s+["']@yourtal\/contracts\/question(\/question)?["']/.test(line) &&
          !/^\s*import\s+type\s/.test(line),
      );
      expect(offenders).toStrictEqual([]);
    }
  });
});
