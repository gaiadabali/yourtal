import type { ResultAsync } from "neverthrow";
import type { BrandReport } from "@yourtal/contracts/report";
import { rollUpBrand } from "../brand-roll-up";
import type { CampaignReportRepository } from "../persistence/campaign-report.repository";
import type { PersistenceFailedError } from "../reports.errors";
import { wrapPersistence } from "../wrap-reports";

/** Retry-aware numbers over the business's own campaigns, floor-gated per campaign. Aggregates only. */
export function getBrandReport(
  repo: CampaignReportRepository,
  businessId: string,
): ResultAsync<BrandReport, PersistenceFailedError> {
  return wrapPersistence(
    Promise.all([repo.brandAttemptAggregates(businessId), repo.businessAudiences(businessId)]).then(
      ([campaigns, audiences]) => rollUpBrand(campaigns, audiences.includes("teen")),
    ),
  );
}
