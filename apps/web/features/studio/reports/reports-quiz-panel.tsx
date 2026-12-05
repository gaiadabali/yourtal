import type { CampaignReport, QuestionFunnelRow } from "@yourtal/contracts/report";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { DataTable } from "@yourtal/ui/data-table";
import { KeyValue } from "@yourtal/ui/key-value";
import { getStudioTranslator, type SupportedLocale } from "../studio-i18n";

export interface ReportsQuizPanelProps {
  report: CampaignReport;
  locale: SupportedLocale;
}

function percent(value: number | null): string | null {
  return value === null ? null : `${Math.round(value * 100)}`;
}

/**
 * First-try accuracy is the headline; best-try shows what another go
 * adds. Both and the per-question funnel are aggregates the server has
 * already floored, so a `null` here is "too few to show", never zero.
 */
export function ReportsQuizPanel({ report, locale }: ReportsQuizPanelProps) {
  const t = getStudioTranslator(locale);
  const first = percent(report.firstAttemptAccuracy);
  const best = percent(report.bestAttemptAccuracy);
  const hidden = t("reportsQuiz.hiddenValue");
  const show = (value: number | null) => (value === null ? hidden : value);

  const headline =
    first === null
      ? t("reportsQuiz.headlineEmpty")
      : best === null
        ? t("reportsQuiz.headlineFirstOnly", { first })
        : t("reportsQuiz.headline", { first, best });

  return (
    <Card>
      <CardHeader>
        <CardTitle as="h3">{t("reportsQuiz.title")}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <p className="text-body-sm">{headline}</p>
        <KeyValue
          items={[
            {
              key: "firstAttempt",
              label: t("reportsQuiz.firstAttempt"),
              value: first === null ? hidden : `${first}%`,
            },
            {
              key: "bestAttempt",
              label: t("reportsQuiz.bestAttempt"),
              value: best === null ? hidden : `${best}%`,
            },
            {
              key: "attemptsPerPerson",
              label: t("reportsQuiz.attemptsPerPerson"),
              value:
                report.attemptsPerPerson === null ? hidden : report.attemptsPerPerson.toFixed(1),
            },
            {
              key: "retriedShare",
              label: t("reportsQuiz.retriedShare"),
              value:
                report.retriedShare === null ? hidden : `${Math.round(report.retriedShare * 100)}%`,
            },
          ]}
        />
        {report.questionFunnel.length === 0 ? (
          <p className="text-body-sm text-fg-muted">{t("reportsQuiz.funnel.empty")}</p>
        ) : (
          <DataTable<QuestionFunnelRow>
            caption={t("reportsQuiz.funnel.caption")}
            rows={[...report.questionFunnel]}
            getRowKey={(row) => String(row.position)}
            columns={[
              {
                key: "question",
                header: t("reportsQuiz.funnel.questionHeader"),
                cell: (row) => t("reportsQuiz.funnel.question", { number: row.position + 1 }),
              },
              {
                key: "reached",
                header: t("reportsQuiz.funnel.reachedHeader"),
                cell: (row) => show(row.reached),
              },
              {
                key: "attempted",
                header: t("reportsQuiz.funnel.attemptedHeader"),
                cell: (row) => show(row.attempted),
              },
              {
                key: "correct",
                header: t("reportsQuiz.funnel.correctHeader"),
                cell: (row) => show(row.correct),
              },
              {
                key: "time",
                header: t("reportsQuiz.funnel.timeHeader"),
                cell: (row) =>
                  row.averageTimeToAnswerMs === null
                    ? hidden
                    : t("reportsQuiz.funnel.seconds", {
                        value: (row.averageTimeToAnswerMs / 1000).toFixed(1),
                      }),
              },
            ]}
          />
        )}
      </CardContent>
    </Card>
  );
}
