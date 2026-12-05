import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type { Question } from "@yourtal/contracts/question/question";
import { ANSWER_KEY_FIELDS } from "@yourtal/contracts/question/presented";
import { chooseRetryQuestions, presentForAttempt, scoreRetry } from "./retry-questions";
import { multipleChoice } from "./testing/in-memory-retry";

const secret = "test-checkpoint-secret-not-a-real-one";
const bank = Array.from({ length: 15 }, (_, index) => multipleChoice(randomUUID(), index));

describe("chooseRetryQuestions", () => {
  it("asks questions the viewer has not seen yet first", () => {
    const seen = new Set(bank.slice(0, 10).map((question) => question.id));
    const picked = chooseRetryQuestions(bank, seen, randomUUID(), 5, secret);
    expect(picked).toHaveLength(5);
    expect(picked.every((question) => !seen.has(question.id))).toBe(true);
  });

  it("tops up from seen questions once the unseen run out, never repeating one", () => {
    const seen = new Set(bank.slice(0, 13).map((question) => question.id));
    const picked = chooseRetryQuestions(bank, seen, randomUUID(), 5, secret);
    expect(picked).toHaveLength(5);
    expect(new Set(picked.map((question) => question.id)).size).toBe(5);
    expect(picked.slice(0, 2).every((question) => !seen.has(question.id))).toBe(true);
  });

  it("is seeded by the attempt: the same attempt draws the same, another usually not", () => {
    const attemptId = randomUUID();
    const ids = (id: string) =>
      chooseRetryQuestions(bank, new Set(), id, 5, secret).map((question) => question.id);
    expect(ids(attemptId)).toEqual(ids(attemptId));
    const others = Array.from({ length: 5 }, () => ids(randomUUID()).join());
    expect(others.some((other) => other !== ids(attemptId).join())).toBe(true);
  });

  it("returns fewer only when the whole bank is smaller", () => {
    expect(chooseRetryQuestions(bank.slice(0, 2), new Set(), randomUUID(), 5, secret)).toHaveLength(
      2,
    );
  });
});

describe("presentForAttempt", () => {
  it("carries no answer key and is stable for the attempt", () => {
    const attemptId = randomUUID();
    const question = bank[0];
    if (question === undefined) throw new Error("no question");
    const presented = presentForAttempt(question, attemptId, secret);
    for (const field of ANSWER_KEY_FIELDS) expect(presented).not.toHaveProperty(field);
    expect(presentForAttempt(question, attemptId, secret)).toEqual(presented);
  });
});

describe("scoreRetry", () => {
  const asked = bank.slice(0, 5);
  const ids = asked.map((question) => question.id);
  const right = (question: Question) =>
    question.type === "multiple_choice" ? question.correctOptionId : undefined;
  const wrong = (question: Question) =>
    question.type === "multiple_choice" ? question.options[0]?.id : undefined;

  it("scores only the attempt's own questions, in its order, first answer wins", () => {
    const [q0, q1, q2] = asked;
    if (q0 === undefined || q1 === undefined || q2 === undefined) throw new Error("bank");
    const foreign = bank[10];
    if (foreign === undefined) throw new Error("bank");
    const scored = scoreRetry(ids, bank, {
      answers: [
        { questionId: q0.id, selectedOptionId: right(q0) },
        { questionId: q0.id, selectedOptionId: wrong(q0) },
        { questionId: q1.id, selectedOptionId: wrong(q1) },
        { questionId: q2.id, selectedOptionId: right(q2) },
        { questionId: foreign.id, selectedOptionId: right(foreign) },
      ],
    });
    expect(scored.asked).toBe(5);
    expect(scored.correct).toBe(2);
    expect(scored.answers.map((answer) => answer.position)).toEqual([0, 1, 2, 3, 4]);
  });

  it("counts a blank, or a question withdrawn from the bank, as asked and wrong", () => {
    const withdrawn = ids.slice(1);
    const scored = scoreRetry(ids, bank.slice(1), {
      answers: asked.map((question) => ({
        questionId: question.id,
        selectedOptionId: right(question),
      })),
    });
    expect(scored.asked).toBe(5);
    expect(scored.correct).toBe(withdrawn.length);
    expect(scoreRetry(ids, bank, { answers: [] }).correct).toBe(0);
  });
});
