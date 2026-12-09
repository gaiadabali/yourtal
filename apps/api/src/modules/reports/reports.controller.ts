import { Controller, Get, Inject, NotFoundException, Param } from "@nestjs/common";
import type { AppConfig } from "../../config/app-config";
import { APP_CONFIG } from "../../config/app-config.module";
import type { VoucherStatusReport } from "@yourtal/contracts/report/voucher-status-report";
import type { AppDb } from "../../shared/persistence/drizzle-client";
import { Authorize } from "../../shared/authz/authorize.decorator";
import { NotValueMoving } from "../../shared/idempotency/idempotent.decorator";
import { LEDGER_INTERNAL_CLIENT } from "../../shared/ledger-client/ledger-internal-client";
import type { LedgerInternalClient } from "../../shared/ledger-client/ledger-internal-client";
import { VOUCHER_INTERNAL_CLIENT } from "../../shared/voucher-client/voucher-internal-client";
import type { VoucherInternalClient } from "../../shared/voucher-client/voucher-internal-client";
import { CAMPAIGN_REPORT_REPOSITORY } from "./persistence/campaign-report.repository";
import type { CampaignReportRepository } from "./persistence/campaign-report.repository";
import { mapReportsErrorToHttpException } from "./to-http-exception";
import { getCampaignReport } from "./use-cases/get-campaign-report.use-case";
import { getBrandReport } from "./use-cases/get-brand-report.use-case";
import { getVoucherStatusReport } from "./use-cases/get-voucher-status-report.use-case";
import { REPORTS_DB } from "./reports.tokens";

/**
 * 7.6: Studio reports. Reuses the pre-existing `report` resource kind and
 * policy (`policies/resource_policies/report.yaml`, already built) -- no
 * new Cerbos surface needed. `view` only; `export` (CSV/PDF) is not asked
 * for by 7.6's own spec.
 */
@Controller("api/:tenantId/studio/reports")
export class ReportsController {
  constructor(
    @Inject(CAMPAIGN_REPORT_REPOSITORY) private readonly reports: CampaignReportRepository,
    @Inject(LEDGER_INTERNAL_CLIENT) private readonly ledger: LedgerInternalClient,
    @Inject(VOUCHER_INTERNAL_CLIENT) private readonly vouchers: VoucherInternalClient,
    @Inject(REPORTS_DB) private readonly db: AppDb,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  /** 13.10: the business's own vouchers by status, cohort-floored. */
  @Authorize({ kind: "report", action: "view" })
  @NotValueMoving("A read.")
  @Get("vouchers")
  async voucherStatus(@Param("tenantId") tenantId: string): Promise<VoucherStatusReport> {
    const report = await getVoucherStatusReport(this.db, this.vouchers, tenantId);
    if (report === null)
      throw new NotFoundException({ code: "not_found", message: "No such business." });
    return report;
  }

  /** Retry-aware roll-up over this business's own campaigns; the tenant is the only scope. */
  @Authorize({ kind: "report", action: "view" })
  @NotValueMoving("A read.")
  @Get("brand")
  async brandReport(@Param("tenantId") tenantId: string) {
    const result = await getBrandReport(this.reports, tenantId);
    if (result.isErr()) throw mapReportsErrorToHttpException(result.error);
    return result.value;
  }

  @Authorize({ kind: "report", action: "view" })
  @NotValueMoving("A read.")
  @Get("campaigns/:campaignId")
  async campaignReport(
    @Param("tenantId") tenantId: string,
    @Param("campaignId") campaignId: string,
  ) {
    const result = await getCampaignReport(
      this.reports,
      this.ledger,
      this.vouchers,
      tenantId,
      campaignId,
      { channelBreakdown: this.config.channelBreakdown?.enabled === true },
    );
    if (result.isErr()) throw mapReportsErrorToHttpException(result.error);
    return result.value;
  }
}
