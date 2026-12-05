import {
  quizRetryResultSchema,
  quizRetryStartedSchema,
  quizRetryStatusSchema,
  quizRetrySubmitSchema,
} from "../watch/quiz-retry";
import type { ContractComponent } from "./schema-registry";

/**
 * Best-score retries (owner decision 2026-12-04), split out of
 * `schema-registry.ts` for the same 300-line reason the report half gives.
 */
export const QUIZ_RETRY_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "QuizRetryStatus",
    schema: quizRetryStatusSchema,
    description:
      "Where a completed per_question session's retries stand: first and best score, the points the best score has earned and the most it can, retries taken, when the window closes, and whether a retry may start now (and if not, why).",
    crossFieldRules: [],
  },
  {
    id: "QuizRetryStarted",
    schema: quizRetryStartedSchema,
    description:
      "An open retry: its questions, answer-free with options shuffled for this attempt, and when it runs out.",
    crossFieldRules: [],
  },
  {
    id: "QuizRetrySubmit",
    schema: quizRetrySubmitSchema,
    description: "A whole retry's answers, sent once.",
    crossFieldRules: [],
  },
  {
    id: "QuizRetryResult",
    schema: quizRetryResultSchema,
    description:
      "A submitted retry's score and what it added. Never which answers were right: a retry answers with the score only.",
    crossFieldRules: [],
  },
];
