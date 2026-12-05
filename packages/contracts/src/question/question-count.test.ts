import { describe, expect, it } from "vitest";
import {
  DEFAULT_QUESTIONS,
  END_QUIZ_BELOW_SECONDS,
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

  it("asks short content as an end quiz", () => {
    expect(questionPlacementFor(END_QUIZ_BELOW_SECONDS - 1)).toBe("end_quiz");
    expect(questionPlacementFor(END_QUIZ_BELOW_SECONDS)).toBe("in_content");
    expect(endQuizSchedule(45, 3)).toEqual([44, 44, 44]);
    expect(endQuizSchedule(45, 0)).toEqual([]);
  });
});
