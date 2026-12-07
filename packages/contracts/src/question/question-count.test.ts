import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUESTIONS,
  MAX_QUESTIONS,
  MIN_QUESTIONS,
  endQuizSchedule,
  questionCountSchema,
  questionPlacementFor,
  questionPlacementForTerms,
  questionsOwedFor,
  requiredBankSizeForCount,
} from "./question-count";
import { questionsAskedFor } from "./question-bank";

describe("question count", () => {
  it("is 3 to 10, defaulting to 5", () => {
    expect([MIN_QUESTIONS, DEFAULT_QUESTIONS, MAX_QUESTIONS]).toEqual([3, 5, 10]);
    expect(questionCountSchema.safeParse(2).success).toBe(false);
    expect(questionCountSchema.safeParse(3).success).toBe(true);
    expect(questionCountSchema.safeParse(10).success).toBe(true);
    expect(questionCountSchema.safeParse(11).success).toBe(false);
    expect(requiredBankSizeForCount(5)).toBe(15);
  });

  it("per_question terms owe their frozen count, whatever the length", () => {
    expect(
      questionsOwedFor({ scoringRule: "per_question", questionCount: 3, durationSeconds: 45 }),
    ).toBe(3);
    expect(
      questionsOwedFor({ scoringRule: "per_question", questionCount: 7, durationSeconds: 3600 }),
    ).toBe(7);
  });

  it("older terms keep F10's formula, so grandfathered sessions behave as before", () => {
    for (const durationSeconds of [30, 75, 600, 1800, 7200]) {
      const terms = { scoringRule: "base_only" as const, questionCount: 9, durationSeconds };
      expect(questionsOwedFor(terms)).toBe(questionsAskedFor(durationSeconds));
      expect(questionPlacementForTerms(terms)).toBe("in_content");
    }
  });

  it("asks every length, and so every ad format, as an end quiz (owner 2026-12-05)", () => {
    for (const seconds of [10, 45, 179, 180, 900, 7_200]) {
      expect(questionPlacementFor(seconds)).toBe("end_quiz");
      expect(
        questionPlacementForTerms({
          scoringRule: "per_question",
          questionCount: 5,
          durationSeconds: seconds,
        }),
      ).toBe("end_quiz");
    }
    expect(endQuizSchedule(45, 3)).toEqual([44, 44, 44]);
    expect(endQuizSchedule(45, 0)).toEqual([]);
  });
});
