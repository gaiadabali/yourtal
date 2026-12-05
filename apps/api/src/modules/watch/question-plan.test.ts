import { describe, expect, it } from "vitest";
import { questionsAskedFor } from "@yourtal/contracts/question/question-bank";
import { questionPlanFor } from "./question-plan";

const secret = "test-checkpoint-secret-not-a-real-one";
const sessionId = "00000000-0000-4000-8000-00000000a001";

describe("questionPlanFor", () => {
  it("asks the author's frozen count in content for per_question terms of 3 minutes or more", () => {
    const plan = questionPlanFor(
      sessionId,
      { scoringRule: "per_question", questionCount: 7, durationSeconds: 600 },
      secret,
    );
    expect(plan.placement).toBe("in_content");
    expect(plan.schedule).toHaveLength(7);
    expect([...plan.schedule].sort((a, b) => a - b)).toEqual(plan.schedule);
  });

  it("puts every question of short per_question content at the end, so the quiz opens only once covered", () => {
    const plan = questionPlanFor(
      sessionId,
      { scoringRule: "per_question", questionCount: 3, durationSeconds: 45 },
      secret,
    );
    expect(plan.placement).toBe("end_quiz");
    expect(plan.schedule).toEqual([44, 44, 44]);
  });

  it("keeps F10's duration formula for grandfathered terms, whatever count they froze", () => {
    for (const durationSeconds of [45, 120, 600, 1_800]) {
      const plan = questionPlanFor(
        sessionId,
        { scoringRule: "base_plus_accuracy_bonus", questionCount: 2, durationSeconds },
        secret,
      );
      expect(plan.placement).toBe("in_content");
      expect(plan.schedule.length).toBeLessThanOrEqual(questionsAskedFor(durationSeconds));
      if (durationSeconds >= 120) {
        expect(plan.schedule).toHaveLength(questionsAskedFor(durationSeconds));
      }
    }
  });

  it("is the same plan every time for the same session (the watch and checkpoint controllers agree)", () => {
    const terms = { scoringRule: "per_question" as const, questionCount: 5, durationSeconds: 900 };
    expect(questionPlanFor(sessionId, terms, secret)).toEqual(
      questionPlanFor(sessionId, terms, secret),
    );
  });
});
