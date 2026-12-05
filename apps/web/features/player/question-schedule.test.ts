import { describe, expect, it } from "vitest";
import { questionsAskedFor as authoritative } from "@yourtal/contracts/question/question-bank";
import { questionsAskedFor as clientCopy } from "./question-schedule";

/**
 * This file may `import type` from `@yourtal/contracts/question/question-bank`
 * or, as here, take a runtime import in a `.test.ts` — the eslint boundary
 * (EW-04/5.2.e) applies to the shipped browser bundle, not to a test file
 * that never ships. Proves `question-schedule.ts`'s cosmetic copy has not
 * drifted from the one `checkpoint.controller.ts` actually enforces.
 */
describe("question-schedule's client copy matches the authoritative F10 formula", () => {
  it.each([0, 1, 30, 59, 60, 90, 299, 300, 600, 900, 1_500, 3_600, 10_800])(
    "durationSeconds=%i",
    (durationSeconds) => {
      expect(clientCopy(durationSeconds)).toBe(authoritative(durationSeconds));
    },
  );
});

describe("question-schedule's author-count mirror matches the contract", () => {
  it("has the same limits and rules", async () => {
    const real = await import("@yourtal/contracts/question/question-count");
    const mine = await import("./question-schedule");
    expect([mine.MIN_QUESTIONS, mine.DEFAULT_QUESTIONS, mine.MAX_QUESTIONS]).toEqual([
      real.MIN_QUESTIONS,
      real.DEFAULT_QUESTIONS,
      real.MAX_QUESTIONS,
    ]);
    expect(mine.END_QUIZ_BELOW_SECONDS).toBe(real.END_QUIZ_BELOW_SECONDS);
    for (const seconds of [0, 45, 179, 180, 900]) {
      expect(mine.questionPlacementFor(seconds)).toBe(real.questionPlacementFor(seconds));
    }
    for (const count of [3, 5, 10]) {
      expect(mine.requiredBankSizeForCount(count)).toBe(real.requiredBankSizeForCount(count));
    }
  });

  it("previews the per-answer share as the floor", async () => {
    const { perAnswerShare } = await import("./question-schedule");
    const { questionShare } = await import("@yourtal/contracts/watch/reward-for-completion");
    expect(perAnswerShare(100, 5)).toBe(20);
    expect(perAnswerShare(100, 3)).toBe(33);
    expect(perAnswerShare(100, 3)).toBe(questionShare(100, 3, 1));
    expect(perAnswerShare(100, 0)).toBe(0);
  });
});
