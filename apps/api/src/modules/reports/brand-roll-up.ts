import type { Audience } from "@yourtal/contracts/audience/audience";
import { REPORT_FORMATS, type ReportFormat } from "@yourtal/contracts/campaign/ad-format";
import type { BrandReport } from "@yourtal/contracts/report";
import { COHORT_FLOOR } from "./cohort-floor";
import { deriveAttemptMetrics } from "./quiz-metrics";
import type { AttemptAggregates } from "./quiz-metrics";

export interface BrandCampaignAggregates {
  readonly audience: Audience;
  /** docs/16 Y: what the campaign is, for the format split. */
  readonly format: ReportFormat;
  readonly aggregates: AttemptAggregates;
}

/**
 * Sums the campaigns that cleared their OWN floor; the rest are left out
 * whole, so none can be recovered from the total.
 */
export function rollUpBrand(campaigns: readonly BrandCampaignAggregates[]): BrandReport {
  const included = campaigns.filter((c) => c.aggregates.people >= COHORT_FLOOR);
  if (included.length === 0) return { suppressed: true, floor: COHORT_FLOOR };
  const total = sumAggregates(included);
  // Each format is rolled up from its own included campaigns under the same floor.
  const byFormat = REPORT_FORMATS.flatMap((format) => {
    const group = included.filter((c) => c.format === format);
    if (group.length === 0) return [];
    const sum = sumAggregates(group);
    return [
      {
        format,
        campaigns: group.length,
        participants: sum.people,
        ...deriveAttemptMetrics(sum, COHORT_FLOOR),
      },
    ];
  });
  return {
    suppressed: false,
    campaigns: included.length,
    participants: total.people,
    ...deriveAttemptMetrics(total, COHORT_FLOOR),
    byFormat,
  };
}

function sumAggregates(campaigns: readonly BrandCampaignAggregates[]): AttemptAggregates {
  return campaigns.reduce(
    (sum, c) => ({
      people: sum.people + c.aggregates.people,
      firstAsked: sum.firstAsked + c.aggregates.firstAsked,
      firstCorrect: sum.firstCorrect + c.aggregates.firstCorrect,
      bestRatioSum: sum.bestRatioSum + c.aggregates.bestRatioSum,
      attempts: sum.attempts + c.aggregates.attempts,
      retriedPeople: sum.retriedPeople + c.aggregates.retriedPeople,
    }),
    { people: 0, firstAsked: 0, firstCorrect: 0, bestRatioSum: 0, attempts: 0, retriedPeople: 0 },
  );
}
