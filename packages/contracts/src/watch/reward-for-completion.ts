/**
 * How many points a completed, earning session is owed. 5.3.a, YT-0124.
 *
 * The terms version this session entered under says which rule applies
 * (frozen, never the campaign's current, possibly-edited config: EW-20).
 * `services/ledger/internal/reward/terms.go` (`TermsPoints`,
 * `QuestionShare`, `TopUpPoints`) computes the same numbers and refuses a
 * grant that disagrees, so the two must change together; the shared vectors
 * in `reward-vectors.json` are run by both test suites.
 *
 * - `base_only`: the base, whatever the score.
 * - `base_plus_accuracy_bonus`: the base, plus the whole bonus only for a
 *   perfect score (F96). No questions asked earns no bonus.
 * - `per_question` (owner decision 2026-12-04): reward R over N questions,
 *   k correct pays `floor(R × k / N)`; N correct pays exactly R. The bonus
 *   is a first-attempt bonus, paid only when the first attempt is perfect.
 *   Retries pay only the difference up to the best score (`topUpPoints`).
 */
export type ScoringRule = "base_only" | "base_plus_accuracy_bonus" | "per_question";

export interface RewardTerms {
  readonly rewardPoints: number;
  readonly accuracyBonusPoints: number;
  readonly scoringRule: ScoringRule;
}

/**
 * `floor(R × k / N)`, in exact integer arithmetic. `k` is clamped to
 * `0..N`, so `share(N) = R` and nothing above R is ever owed. No questions
 * means nothing to divide the reward over, and pays 0.
 */
export function questionShare(
  rewardPoints: number,
  questionCount: number,
  correct: number,
): number {
  if (questionCount <= 0 || rewardPoints <= 0) return 0;
  const k = Math.min(Math.max(0, Math.trunc(correct)), questionCount);
  const product = rewardPoints * k;
  return (product - (product % questionCount)) / questionCount;
}

export function pointsForCompletion(terms: RewardTerms, asked: number, correct: number): number {
  // No questions asked means no accuracy to reward; the ledger's TermsPoints agrees.
  const perfectScore = asked > 0 && correct >= asked;
  if (terms.scoringRule === "per_question") {
    const share = questionShare(terms.rewardPoints, asked, correct);
    return share + (perfectScore ? terms.accuracyBonusPoints : 0);
  }
  const earnsBonus = terms.scoringRule === "base_plus_accuracy_bonus" && perfectScore;
  return terms.rewardPoints + (earnsBonus ? terms.accuracyBonusPoints : 0);
}

/**
 * What a retry adds: the share of the new score minus the share already
 * paid for the best earlier score, never negative. A retry never earns the
 * first-attempt bonus, and the shares of a run of attempts always sum to
 * `questionShare(best)`, which is at most R.
 */
export function topUpPoints(
  rewardPoints: number,
  questionCount: number,
  priorBestCorrect: number,
  correct: number,
): number {
  return Math.max(
    0,
    questionShare(rewardPoints, questionCount, correct) -
      questionShare(rewardPoints, questionCount, priorBestCorrect),
  );
}

/**
 * The profile-level uplift (owner 2026-12-07): `points + floor(points × bps / 10000)`,
 * in exact integer arithmetic, frozen on the session at its start. 0 bps pays
 * the points unchanged. services/ledger's `ApplyUplift` computes the same
 * number from the attested bps and refuses a grant that disagrees; both run
 * the `uplift` vectors in `reward-vectors.json`.
 */
export function applyUplift(points: number, upliftBps: number): number {
  if (points <= 0 || upliftBps <= 0) return points;
  const product = points * upliftBps;
  return points + (product - (product % 10_000)) / 10_000;
}
