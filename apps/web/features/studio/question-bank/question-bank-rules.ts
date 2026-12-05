/**
 * The platform guardrail on a campaign's question bank (docs/06 §4.1): the
 * bank must be at least 3x the number of questions a viewer is asked, so no
 * single shared answer key covers every viewer. The author picks how many
 * questions are asked (3 to 10), so the bank size follows that count.
 *
 * Pure functions so `question-bank-screen.tsx` can show the worked-out
 * numbers, not a flat "not enough questions".
 */

import { requiredBankSizeForCount } from "../../player/question-schedule";

/** The anti-sharing minimum bank size for a given asked count: at least 3x. */
export const computeMinBankSize = requiredBankSizeForCount;

export interface BankSizeEvaluation {
  askedCount: number;
  requiredBankSize: number;
  actualBankSize: number;
  meetsRequirement: boolean;
  /** Which explanation applies; `describeBankSize` words it for the author. */
  kind: "ok" | "short";
}

/**
 * Evaluates one campaign's bank against the rule for its question count.
 * `actualBankSize` should be the count of COMPLETE questions (see
 * `toPublishableQuestionInput`): an empty in-progress draft defends nothing.
 */
export function evaluateBankSize(askedCount: number, actualBankSize: number): BankSizeEvaluation {
  const requiredBankSize = computeMinBankSize(askedCount);
  const meetsRequirement = actualBankSize >= requiredBankSize;
  return {
    askedCount,
    requiredBankSize,
    actualBankSize,
    meetsRequirement,
    kind: meetsRequirement ? "ok" : "short",
  };
}

/** The worked-out explanation under the bank-size badge, in the author's language. */
export function describeBankSize(
  evaluation: BankSizeEvaluation,
  t: (key: string, values?: Record<string, number>) => string,
): string {
  const values = {
    asked: evaluation.askedCount,
    actual: evaluation.actualBankSize,
    required: evaluation.requiredBankSize,
  };
  return evaluation.kind === "ok"
    ? t("questionBank.bankRules.ok", values)
    : t("questionBank.bankRules.short", {
        ...values,
        missing: evaluation.requiredBankSize - evaluation.actualBankSize,
      });
}
