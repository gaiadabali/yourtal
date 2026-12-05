import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import {
  endQuizSchedule,
  questionPlacementForTerms,
  questionsOwedFor,
  type QuestionPlacement,
} from "@yourtal/contracts/question/question-count";
import { checkpointSchedule } from "@yourtal/contracts/watch/checkpoint-token";

export interface QuestionPlan {
  readonly placement: QuestionPlacement;
  /** The second each checkpoint opens at; its length is what the session owes. */
  readonly schedule: readonly number[];
}

/**
 * The one place a session's question count and times come from, for the
 * watch and checkpoint controllers alike. The count is the FROZEN terms'
 * (`questionsOwedFor`: the author's 3-10 for `per_question`, F10's duration
 * formula for grandfathered terms); short `per_question` content asks every
 * question as an end quiz once the video is covered.
 */
export function questionPlanFor(
  sessionId: string,
  terms: Pick<CampaignTerms, "scoringRule" | "questionCount" | "durationSeconds">,
  secret: string,
): QuestionPlan {
  const placement = questionPlacementForTerms(terms);
  const count = questionsOwedFor(terms);
  const schedule =
    placement === "end_quiz"
      ? endQuizSchedule(terms.durationSeconds, count)
      : checkpointSchedule({ sessionId, durationSeconds: terms.durationSeconds, count, secret });
  return { placement, schedule };
}
