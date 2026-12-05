import * as z from "zod";
import { BANK_MULTIPLE, questionsAskedFor } from "./question-bank";

/**
 * How many questions a campaign asks, chosen by its author and frozen into
 * the terms version (owner decision 2026-12-04, superseding F10's formula
 * for new terms): at least 3, 5 by default, at most 10. Every content
 * length asks at least 3.
 */
export const MIN_QUESTIONS = 3;
export const DEFAULT_QUESTIONS = 5;
export const MAX_QUESTIONS = 10;

export const questionCountSchema = z.number().int().min(MIN_QUESTIONS).max(MAX_QUESTIONS);
export type QuestionCount = z.infer<typeof questionCountSchema>;

export type QuestionPlacement = "in_content" | "end_quiz";

/**
 * Owner requirement 2026-12-05 (docs/16 Y): for every ad format (video, short,
 * image, audio) ALL questions come at the end, once the content has finished.
 * The length no longer matters, so `_durationSeconds` is kept only so existing
 * callers need no change. (It was 3 minutes in decision W1.)
 */
export function questionPlacementFor(_durationSeconds: number): QuestionPlacement {
  return "end_quiz";
}

/** The approved bank a campaign asking `questionCount` needs (same 3x rule as before). */
export function requiredBankSizeForCount(questionCount: number): number {
  return questionCount * BANK_MULTIPLE;
}

/**
 * An end quiz's checkpoint times: every question at the last second, so the
 * server's "reached it" gate opens only once the whole video is covered.
 */
export function endQuizSchedule(durationSeconds: number, count: number): readonly number[] {
  if (count <= 0) return [];
  return Array.from({ length: count }, () => Math.max(0, Math.floor(durationSeconds) - 1));
}

/** The terms fields that decide how many questions a session owes. */
export interface QuestionTerms {
  readonly scoringRule: "base_only" | "base_plus_accuracy_bonus" | "per_question";
  readonly questionCount: number;
  readonly durationSeconds: number;
}

/**
 * How many questions a session under these frozen terms is asked.
 *
 * `per_question` terms carry the author's frozen count. Older terms keep
 * F10's duration formula exactly as before, so a live grandfathered campaign
 * (or a session in flight under one) behaves as it did when it was approved.
 */
export function questionsOwedFor(terms: QuestionTerms): number {
  return terms.scoringRule === "per_question"
    ? terms.questionCount
    : questionsAskedFor(terms.durationSeconds);
}

/**
 * Where these terms ask their questions. Old terms always used in-content
 * checkpoints (and short ones asked none); `per_question` terms always use an
 * end quiz.
 */
export function questionPlacementForTerms(terms: QuestionTerms): QuestionPlacement {
  return terms.scoringRule === "per_question"
    ? questionPlacementFor(terms.durationSeconds)
    : "in_content";
}
