import type { Campaign } from "@yourtal/contracts/campaign";
import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import { perAnswerShare, questionPlacementFor } from "@/features/player/question-schedule";
import { getCampaignTranslator, type SupportedLocale } from "./campaign-i18n";

/**
 * Plain-language scoring-rule copy for the entry card (YT-0411). Kept as a
 * pure, table-driven function so the wording is exhaustive over
 * `CampaignScoringRule` and a new rule added to the contract fails this
 * file to compile, per docs/13b-typescript-standards.md §4's exhaustiveness
 * discipline.
 *
 * Reads its copy from the `campaign` message catalogue via
 * `campaign-i18n.ts` rather than a second hand-rolled per-locale string
 * map. No default `locale` (6.1.c) — a caller that forgets it must fail to
 * compile, not silently render the wrong region's language.
 */
/** What a per-question rule needs to state its numbers; without it the copy stays general. */
export interface PerQuestionScoringContext {
  rewardPoints: number;
  questionCount: number;
  /** The first-time bonus, 0 when there is none. */
  bonusPoints: number;
  durationSeconds: number;
}

/**
 * The per-question terms in plain words: the most a viewer can earn, what each
 * right answer is worth, when the questions come, that missed answers can be
 * retried, and the first-time bonus when there is one.
 */
function describePerQuestion(context: PerQuestionScoringContext, locale: SupportedLocale): string {
  const t = getCampaignTranslator(locale);
  const pts = (value: number) => formatPointsIn(locale, asDisplayPoints(Math.max(0, value)));
  const placement = questionPlacementFor(context.durationSeconds);
  const sentence = t(
    placement === "end_quiz" ? "entry.scoringPerQuestionEnd" : "entry.scoringPerQuestionInVideo",
    {
      max: pts(context.rewardPoints),
      each: pts(perAnswerShare(context.rewardPoints, context.questionCount)),
      count: context.questionCount,
    },
  );
  return context.bonusPoints > 0
    ? `${sentence} ${t("entry.scoringFirstTimeBonus", { bonus: pts(context.bonusPoints) })}`
    : sentence;
}

export function describeScoringRule(
  scoringRule: Campaign["scoringRule"],
  locale: SupportedLocale,
  perQuestion?: PerQuestionScoringContext,
): string {
  const t = getCampaignTranslator(locale);
  switch (scoringRule) {
    case "per_question":
      return perQuestion === undefined
        ? t("entry.scoringPerQuestionGeneral")
        : describePerQuestion(perQuestion, locale);
    case "base_only":
      return t("entry.scoringBaseOnly");
    case "base_plus_accuracy_bonus":
      return t("entry.scoringBaseBonus");
    default: {
      const exhaustive: never = scoringRule;
      throw new Error(`Unhandled scoring rule: ${String(exhaustive)}`);
    }
  }
}

/** Question-count copy that reads naturally at zero, one, or many questions. No default `locale` (6.1.c). */
export function describeQuestionCount(questionCount: number, locale: SupportedLocale): string {
  const t = getCampaignTranslator(locale);
  if (questionCount === 0) {
    return t("entry.zeroQuestions");
  }
  return questionCount === 1
    ? t("entry.oneQuestion")
    : t("entry.manyQuestions", { count: questionCount });
}
