import type { BusinessRole } from "@yourtal/contracts/business";
import type { BrandReport, CampaignReportResult } from "@yourtal/contracts/report";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { getStudioTranslator, type SupportedLocale } from "../studio-i18n";
import type { ReportsBundle } from "./reports-data";
import {
  aggregateQuestionTypeCounts,
  summarizeQuestionBank,
  summarizeRedemptionLedger,
  summarizeVoucherStatusReport,
} from "./reports-metrics";
import { ReportsByFormatPanel } from "./reports-by-format-panel";
import { ReportsCampaignFilter } from "./reports-campaign-filter";
import { ReportsCampaignMetricsPanel } from "./reports-campaign-metrics-panel";
import { ReportsCampaignOverviewTable } from "./reports-campaign-overview-table";
import { ReportsProvenanceLegend } from "./reports-provenance-legend";
import { ReportsQuizPanel } from "./reports-quiz-panel";
import { ReportsQuestionBankPanel } from "./reports-question-bank-panel";
import { ReportsRedemptionLedgerPanel } from "./reports-redemption-ledger-panel";
import { ReportsUnavailablePanel } from "./reports-unavailable-panel";
import { UNAVAILABLE_METRICS, VOUCHER_LEDGER_GAP } from "./reports-unavailable-metrics";

export interface ReportsScreenProps {
  /** Already fetched by `page.tsx` — this component does no data access of its own, matching how `TeamScreen` receives `initialRoster` rather than fetching it, and keeping this component plain-`render()`-testable. */
  bundle: ReportsBundle;
  relationships: readonly BusinessRole[];
  /** `undefined` reads as "All campaigns" — see `reports-campaign-filter.tsx`. */
  selectedCampaignId: string | undefined;
  /** `""` or `"?business=<id>"`, threaded through to the campaign filter so it never drops the business switcher's selection. */
  businessQuery: string;
  /** The selected campaign's real 7.6.a report, fetched by `page.tsx` — `undefined` (the default, so existing tests need not pass it) when no campaign is selected, `null` when the API has nothing for it. */
  campaignReport?: CampaignReportResult | null | undefined;
  /** Every listed campaign's own report by id (7.6.a), for the overview table's views, completions and spend. */
  campaignReports?: Readonly<Record<string, CampaignReportResult | null>> | undefined;
  /** The business-wide roll-up (7.6); its split by format shows as a "By format" table, and is left out when absent. */
  brandReport?: BrandReport | null | undefined;
  /**
   * Whether this person's role may see the business's campaigns (Owner, Admin, Marketer,
   * Analyst). False reads as "not yours to see", never as "this business has none".
   */
  campaignsVisible?: boolean;
  /** For saying whose campaigns these are, and which role is looking. */
  businessName?: string;
  roleLabel?: string;
  locale: SupportedLocale;
}

/**
 * The Reports zone's whole tree (YT-0443). A Server Component end to end —
 * `reports-campaign-filter.tsx` is links, not client state, so nothing
 * here needs `"use client"` at all (docs/13b-typescript-standards.md §8).
 *
 * Structural guarantee for the brief's "aggregates only; no interface path
 * to a per-user answer exists": nothing in this subtree accepts, stores or
 * links to a user id. Every prop and every fetched record here is scoped
 * to a business (campaigns, listings, vouchers) or is a business-set
 * configuration (question banks) — there is no per-viewer record anywhere
 * in `packages/contracts` this zone could have drilled into even if it
 * tried. `reports-screen.test.tsx` asserts this by searching the rendered
 * tree for anything shaped like a user id and finding none.
 *
 * Structural guarantee for "open views and rewarded views ... never
 * combinable": both are listed as two SEPARATE `UNAVAILABLE_METRICS`
 * entries (`reports-unavailable-metrics.ts`), never as fields on one
 * shared type, so there is no total anywhere that could sum them — the
 * separation holds even though neither number exists yet.
 */
export function ReportsScreen({
  bundle,
  relationships,
  selectedCampaignId,
  businessQuery,
  campaignReport,
  campaignReports,
  brandReport,
  campaignsVisible = true,
  businessName = "",
  roleLabel = "",
  locale,
}: ReportsScreenProps) {
  const t = getStudioTranslator(locale);
  const isAdvertiser = relationships.includes("advertiser");
  const isSupplier = relationships.includes("supplier");

  const questionBankRows = summarizeQuestionBank(bundle.campaigns, bundle.questionsByCampaignId);
  const selectedCampaign = bundle.campaigns.find((campaign) => campaign.id === selectedCampaignId);
  const selectedRow = selectedCampaign
    ? questionBankRows.find((row) => row.campaignId === selectedCampaign.id)
    : undefined;
  const scopeLabel = selectedCampaign?.title ?? t("reports.filter.allCampaigns");
  const typeCounts = selectedRow
    ? selectedRow.typeCounts
    : aggregateQuestionTypeCounts(questionBankRows);

  // `undefined`: no live source for the full voucher ledger yet (see
  // `reports-data.ts`'s `ReportsBundle.vouchers` doc comment) — an honest
  // gap panel renders instead of the ledger, below, rather than a
  // real-looking table of zeroes.
  const liveStatus = bundle.voucherStatus;
  const redemptionSummary =
    liveStatus !== undefined
      ? liveStatus.suppressed
        ? undefined
        : summarizeVoucherStatusReport(liveStatus)
      : bundle.vouchers
        ? summarizeRedemptionLedger(bundle.vouchers)
        : undefined;

  const relevantGaps = UNAVAILABLE_METRICS.filter(
    (metric) =>
      metric.requiresRelationship === null || relationships.includes(metric.requiresRelationship),
  );
  if (isSupplier && bundle.vouchers === undefined && liveStatus === undefined) {
    relevantGaps.push(VOUCHER_LEDGER_GAP);
  }

  return (
    <div className="flex flex-col gap-6">
      <ReportsProvenanceLegend locale={locale} />

      {isAdvertiser ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2">{t("reports.screen.campaignsTitle")}</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4">
            {campaignsVisible ? (
              <ReportsCampaignOverviewTable
                campaigns={bundle.campaigns}
                reports={campaignReports}
                locale={locale}
              />
            ) : (
              <p className="text-sm font-sans text-fg-muted">
                {t("reports.overview.hiddenForRole", { business: businessName, role: roleLabel })}
              </p>
            )}
            {campaignsVisible && bundle.campaigns.length > 0 ? (
              <ReportsCampaignFilter
                options={bundle.campaigns.map((campaign) => ({
                  id: campaign.id,
                  label: campaign.title,
                }))}
                selectedCampaignId={selectedCampaign?.id}
                businessQuery={businessQuery}
                locale={locale}
              />
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {isAdvertiser && campaignsVisible ? (
        <ReportsCampaignMetricsPanel report={campaignReport} locale={locale} />
      ) : null}

      {isAdvertiser && campaignsVisible && campaignReport?.suppressed === false ? (
        <ReportsQuizPanel report={campaignReport} locale={locale} />
      ) : null}

      {isAdvertiser && campaignsVisible ? (
        <ReportsByFormatPanel report={brandReport} locale={locale} />
      ) : null}

      {isAdvertiser && campaignsVisible ? (
        <ReportsQuestionBankPanel scopeLabel={scopeLabel} typeCounts={typeCounts} locale={locale} />
      ) : null}

      {isSupplier && redemptionSummary ? (
        <ReportsRedemptionLedgerPanel summary={redemptionSummary} locale={locale} />
      ) : null}

      {isSupplier && liveStatus?.suppressed === true ? (
        <Card>
          <CardHeader>
            <CardTitle as="h3">{t("reports.ledger.title")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-sans text-fg-muted">
              {t("reports.ledger.suppressed", { floor: liveStatus.floor })}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {!isAdvertiser && !isSupplier ? (
        <Card>
          <CardHeader>
            <CardTitle as="h2">{t("reports.screen.nothingToReportTitle")}</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-sm font-sans text-fg-muted">
              {t("reports.screen.nothingToReportBody")}
            </p>
          </CardContent>
        </Card>
      ) : null}

      {relevantGaps.length > 0 ? (
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-sans font-semibold text-fg">
            {t("reports.screen.gapsTitle")}
          </h2>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {relevantGaps.map((metric) => (
              <ReportsUnavailablePanel key={metric.id} metric={metric} locale={locale} />
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
