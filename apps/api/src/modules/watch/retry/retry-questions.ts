import type { Question } from "@yourtal/contracts/question/question";
import type { PresentedQuestion } from "@yourtal/contracts/question/presented";
import { selectQuestionsForSession } from "@yourtal/contracts/question/selection";
import type { QuizRetrySubmit } from "@yourtal/contracts/watch/quiz-retry";
import { scoreAgainstKey } from "../question/question-answer.repository";

/**
 * Which questions a retry asks: questions this viewer has not seen yet come
 * first, then the ones they have, each group in an order seeded by the
 * attempt id (owner decision 2026-12-04: fresh questions, reshuffled).
 * Fewer than `count` only when the whole bank is smaller.
 */
export function chooseRetryQuestions(
  bank: readonly Question[],
  seenIds: ReadonlySet<string>,
  attemptId: string,
  count: number,
  secret: string,
): readonly Question[] {
  const byId = new Map(bank.map((question) => [question.id, question]));
  const draw = (pool: readonly Question[], seed: string, take: number): Question[] =>
    selectQuestionsForSession({ sessionId: seed, bank: pool, count: take, secret })
      .map((presented) => byId.get(presented.id))
      .filter((question): question is Question => question !== undefined);

  const unseen = draw(
    bank.filter((question) => !seenIds.has(question.id)),
    `${attemptId}:unseen`,
    count,
  );
  if (unseen.length >= count) return unseen;
  const seen = draw(
    bank.filter((question) => seenIds.has(question.id)),
    `${attemptId}:seen`,
    count - unseen.length,
  );
  return [...unseen, ...seen];
}

/** Answer-free, with options shuffled for this attempt; the same every time it is asked for. */
export function presentForAttempt(
  question: Question,
  attemptId: string,
  secret: string,
): PresentedQuestion {
  const [presented] = selectQuestionsForSession({
    sessionId: `${attemptId}:present`,
    bank: [question],
    count: 1,
    secret,
  });
  if (presented === undefined) throw new Error(`question ${question.id} could not be presented`);
  return presented;
}

export interface ScoredRetryAnswer {
  readonly question: Question;
  readonly position: number;
  readonly selectedOptionId: string | null;
  readonly answeredBool: boolean | null;
  readonly wasCorrect: boolean;
}

/**
 * Scores a whole retry against the questions the ATTEMPT asked, in its own
 * order. An answer to anything else is ignored, a second answer to the same
 * question too, and a question missing from the bank now (withdrawn since)
 * or left blank counts as asked and wrong.
 */
export function scoreRetry(
  questionIds: readonly string[],
  bank: readonly Question[],
  submitted: QuizRetrySubmit,
): { readonly asked: number; readonly correct: number; readonly answers: ScoredRetryAnswer[] } {
  const firstAnswer = new Map<string, QuizRetrySubmit["answers"][number]>();
  for (const answer of submitted.answers) {
    if (!firstAnswer.has(answer.questionId)) firstAnswer.set(answer.questionId, answer);
  }
  const byId = new Map(bank.map((question) => [question.id, question]));
  const answers: ScoredRetryAnswer[] = [];
  let correct = 0;
  questionIds.forEach((questionId, position) => {
    const question = byId.get(questionId);
    const answer = firstAnswer.get(questionId);
    if (question === undefined) return;
    const selectedOptionId = answer?.selectedOptionId ?? null;
    const answeredBool = answer?.answeredBool ?? null;
    const wasCorrect = scoreAgainstKey(question, selectedOptionId, answeredBool);
    if (wasCorrect) correct += 1;
    answers.push({ question, position, selectedOptionId, answeredBool, wasCorrect });
  });
  return { asked: questionIds.length, correct, answers };
}
