import type { Audience } from "@yourtal/contracts/audience/audience";
import { REPORT_FORMATS, type ReportFormat } from "@yourtal/contracts/campaign/ad-format";
import type { BrandReport } from "@yourtal/contracts/report";
import { COHORT_FLOOR, TEEN_COHORT_FLOOR } from "./cohort-floor";
import { deriveAttemptMetrics } from "./quiz-metrics";
import type { AttemptAggregates } from "./quiz-metrics";

export interface BrandCampaignAggregates {
  readonly audience: Audience;
  /** docs/16 Y: what the campaign is, for the format split. */
  readonly format: ReportFormat;
  readonly aggregates: AttemptAggregates;
}

export function floorFor(audience: Audience): number {
  return audience === "teen" ? TEEN_COHORT_FLOOR : COHORT_FLOOR;
}

/**
 * Sums the campaigns that cleared their OWN floor; the rest are left out
 * whole, so none can be recovered from the total. Teen campaigns need 20.
 */
export function rollUpBrand(
  campaigns: readonly BrandCampaignAggregates[],
  businessHasTeenCampaign: boolean,
): BrandReport {
  const included = campaigns.filter((c) => c.aggregates.people >= floorFor(c.audience));
  if (included.length === 0) {
    return {
      suppressed: true,
      floor: businessHasTeenCampaign ? TEEN_COHORT_FLOOR : COHORT_FLOOR,
    };
  }
  const total = sumAggregates(included);
  const floor = included.some((c) => c.audience === "teen") ? TEEN_COHORT_FLOOR : COHORT_FLOOR;
  // Each format is rolled up from its own included campaigns under the same floor rule.
  const byFormat = REPORT_FORMATS.flatMap((format) => {
    const group = included.filter((c) => c.format === format);
    if (group.length === 0) return [];
    const groupFloor = group.some((c) => c.audience === "teen") ? TEEN_COHORT_FLOOR : COHORT_FLOOR;
    const sum = sumAggregates(group);
    return [
      {
        format,
        campaigns: group.length,
        participants: sum.people,
        ...deriveAttemptMetrics(sum, groupFloor),
      },
    ];
  });
  return {
    suppressed: false,
    campaigns: included.length,
    participants: total.people,
    ...deriveAttemptMetrics(total, floor),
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
