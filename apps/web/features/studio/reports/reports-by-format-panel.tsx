import type { BrandFormatRow, BrandReport } from "@yourtal/contracts/report";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { DataTable } from "@yourtal/ui/data-table";
import { getStudioTranslator, type SupportedLocale } from "../studio-i18n";

export interface ReportsByFormatPanelProps {
  /** The brand roll-up; `null` or `undefined` when there is none to show. */
  report: BrandReport | null | undefined;
  locale: SupportedLocale;
}

/**
 * The retry-aware quiz numbers split by what the ad was: video, short, image or audio. The
 * section is left out when the server sent no split (an older server, a roll-up under its
 * cohort floor, or no campaign with enough people). A figure the server withheld for a small
 * group reads "Too few to show", the same words as the per-campaign quiz panel, never a dash
 * that could pass for zero.
 */
export function ReportsByFormatPanel({ report, locale }: ReportsByFormatPanelProps) {
  const t = getStudioTranslator(locale);
  if (!report || report.suppressed || !report.byFormat || report.byFormat.length === 0) {
    return null;
  }
  const hidden = t("reportsQuiz.hiddenValue");
  const numbers = new Intl.NumberFormat(locale);
  const percent = (value: number | null) =>
    value === null ? hidden : `${Math.round(value * 100)}%`;

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h2">{t("reports.byFormat.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <p className="text-body-sm text-fg-muted">{t("reports.byFormat.intro")}</p>
        <DataTable<BrandFormatRow>
          caption={t("reports.byFormat.caption")}
          rows={[...report.byFormat]}
          getRowKey={(row) => row.format}
          columns={[
            {
              key: "format",
              header: t("reports.byFormat.formatHeader"),
              cell: (row) => t(`reports.format.${row.format}`),
            },
            {
              key: "campaigns",
              header: t("reports.byFormat.campaignsHeader"),
              cell: (row) => numbers.format(row.campaigns),
            },
            {
              key: "participants",
              header: t("reports.byFormat.participantsHeader"),
              cell: (row) => numbers.format(row.participants),
            },
            {
              key: "first",
              header: t("reportsQuiz.firstAttempt"),
              cell: (row) => percent(row.firstAttemptAccuracy),
            },
            {
              key: "best",
              header: t("reportsQuiz.bestAttempt"),
              cell: (row) => percent(row.bestAttemptAccuracy),
            },
            {
              key: "attempts",
              header: t("reportsQuiz.attemptsPerPerson"),
              cell: (row) =>
                row.attemptsPerPerson === null ? hidden : row.attemptsPerPerson.toFixed(1),
            },
            {
              key: "retried",
              header: t("reportsQuiz.retriedShare"),
              cell: (row) => percent(row.retriedShare),
            },
          ]}
        />
      </CardContent>
    </Card>
  );
}
