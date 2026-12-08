import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import { formatRewardCash, type CashAmount } from "@/features/campaign/campaign-reward-cash";
import { perAnswerShare, questionPlacementFor } from "./question-schedule";
import { getPlayerTranslator, type SupportedLocale } from "./player-i18n";

export interface TermsCardProps {
  terms: CampaignTerms;
  locale: SupportedLocale;
  /** The most cash a viewer can earn here: the card then leads with it and the points follow. */
  rewardCash?: CashAmount | null | undefined;
}

/**
 * 11.5.a: absolute points from the CURRENT terms (never
 * the old `campaign-reward-split.ts`'s 0.6 placeholder ratio — deleted in
 * 11.5.a, since every real call site now reads its own genuine numbers
 * instead), the question count,
 * and the two facts F10/O-1 make non-negotiable: the reward is all-or-
 * nothing, and a new account's grant is held for review.
 */
export function TermsCard({ terms, locale, rewardCash }: TermsCardProps) {
  const t = getPlayerTranslator(locale);
  const pts = (value: number) => formatPointsIn(locale, asDisplayPoints(value));
  if (terms.scoringRule === "per_question")
    return <PerQuestionTerms terms={terms} locale={locale} rewardCash={rewardCash} />;
  const maxPoints = terms.rewardPoints + terms.accuracyBonusPoints;
  const pointsLabel = pts(maxPoints);

  return (
    <section
      aria-label={t("terms.ariaLabel")}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4"
    >
      {rewardCash ? (
        <p className="text-sm font-sans font-semibold text-fg">
          {t("terms.cash", { cash: formatRewardCash(rewardCash, locale) })}
        </p>
      ) : null}
      <p
        className={
          rewardCash
            ? "text-sm font-sans text-fg-muted"
            : "text-sm font-sans font-semibold text-fg"
        }
      >
        {terms.accuracyBonusPoints > 0
          ? t("terms.pointsWithBonus", { points: pointsLabel })
          : t("terms.points", { points: pointsLabel })}
      </p>
      <p className="text-sm font-sans text-fg-muted">
        {terms.questionCount > 0
          ? t("terms.questionCount", { count: terms.questionCount })
          : t("terms.noQuestions")}
      </p>
      <p className="text-sm font-sans text-fg-muted">{t("terms.stoppingEarly")}</p>
      <p className="text-xs font-sans text-fg-muted">{t("terms.newAccountHold")}</p>
    </section>
  );
}

/** Per-question terms: the most earnable, each answer's share, when the questions come, retries and the first-time bonus. */
function PerQuestionTerms({ terms, locale, rewardCash }: TermsCardProps) {
  const t = getPlayerTranslator(locale);
  const pts = (value: number) => formatPointsIn(locale, asDisplayPoints(value));
  const endQuiz = questionPlacementFor(terms.durationSeconds) === "end_quiz";
  return (
    <section
      aria-label={t("terms.ariaLabel")}
      className="flex flex-col gap-2 rounded-lg border border-border bg-surface-raised p-4"
    >
      {rewardCash ? (
        <p className="text-sm font-sans font-semibold text-fg">
          {t("terms.cashPerQuestion", {
            cash: formatRewardCash(rewardCash, locale),
            each: formatRewardCash(
              {
                amountMinor: perAnswerShare(rewardCash.amountMinor, terms.questionCount),
                currency: rewardCash.currency,
              },
              locale,
            ),
          })}
        </p>
      ) : null}
      <p
        className={
          rewardCash
            ? "text-sm font-sans text-fg-muted"
            : "text-sm font-sans font-semibold text-fg"
        }
      >
        {t("terms.perQuestionPoints", {
          points: pts(terms.rewardPoints),
          each: pts(perAnswerShare(terms.rewardPoints, terms.questionCount)),
        })}
      </p>
      <p className="text-sm font-sans text-fg-muted">
        {t(endQuiz ? "terms.questionsAtEnd" : "terms.questionCount", {
          count: terms.questionCount,
        })}
      </p>
      <p className="text-sm font-sans text-fg-muted">{t("terms.retryHint")}</p>
      {terms.accuracyBonusPoints > 0 ? (
        <p className="text-sm font-sans text-fg-muted">
          {t("terms.firstTimeBonus", { bonus: pts(terms.accuracyBonusPoints) })}
        </p>
      ) : null}
      <p className="text-sm font-sans text-fg-muted">{t("terms.stoppingEarly")}</p>
      <p className="text-xs font-sans text-fg-muted">{t("terms.newAccountHold")}</p>
    </section>
  );
}
