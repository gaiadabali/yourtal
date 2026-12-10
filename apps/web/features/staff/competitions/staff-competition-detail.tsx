import { useFormatter, useTranslations } from "next-intl";
import type { CompetitionAudit } from "@yourtal/contracts/competition/competition";
import { DataTable } from "@yourtal/ui/data-table";
import { Heading } from "@yourtal/ui/heading";
import { KeyValue } from "@yourtal/ui/key-value";
import { Text } from "@yourtal/ui/text";
import { formatStaffTime } from "../staff-time";

type AuditRow = CompetitionAudit["rows"][number];

const mono = (value: string) => <code className="break-all font-mono text-body-sm">{value}</code>;

/** One competition's audit view: the seed commitment, the draw as recorded, and every audit row in order. */
export function StaffCompetitionDetail({ audit }: { readonly audit: CompetitionAudit }) {
  const t = useTranslations("staff.competitions.detail");
  const format = useFormatter();
  const { competition } = audit;
  const draw = competition.draw;
  const when = (iso: string) => formatStaffTime(format, iso, competition.region);

  const columns = [
    {
      key: "at",
      header: t("columnWhen"),
      cell: (row: AuditRow) => when(row.at),
    },
    {
      key: "action",
      header: t("columnAction"),
      cell: (row: AuditRow) => t(`actions.${row.action}`),
    },
    {
      key: "actor",
      header: t("columnActor"),
      cell: (row: AuditRow) => (
        <span className="flex flex-col gap-1">
          <span>{t(`actors.${row.actorKind}`)}</span>
          {mono(row.actorRef)}
        </span>
      ),
    },
    {
      key: "detail",
      header: t("columnDetail"),
      cell: (row: AuditRow) =>
        Object.keys(row.detail).length === 0 ? (
          <Text as="span" tone="muted">
            {t("noDetail")}
          </Text>
        ) : (
          mono(JSON.stringify(row.detail))
        ),
    },
  ];

  return (
    <section aria-labelledby="comp-detail" className="flex flex-col gap-4">
      <Heading id="comp-detail" level={2} size="title">
        {t("heading", { title: competition.title })}
      </Heading>
      <KeyValue
        layout="stacked"
        items={[
          { key: "id", label: t("competitionId"), value: mono(competition.competitionId) },
          { key: "business", label: t("businessId"), value: mono(audit.businessId) },
          {
            key: "commitment",
            label: t("seedCommitment"),
            value: mono(competition.seedCommitment),
          },
        ]}
      />
      <Text size="caption" tone="muted">
        {t("commitmentNote")}
      </Text>
      <Heading level={3} size="title">
        {t("drawHeading")}
      </Heading>
      {draw === null ? (
        <Text tone="muted">{t("notDrawn")}</Text>
      ) : (
        <KeyValue
          layout="stacked"
          items={[
            { key: "algorithm", label: t("algorithm"), value: draw.algorithm },
            { key: "seed", label: t("seed"), value: mono(draw.seed) },
            { key: "digest", label: t("entriesDigest"), value: mono(draw.entriesDigest) },
            { key: "count", label: t("entryCount"), value: String(draw.entryCount) },
            {
              key: "winner",
              label: t("winnerIndex"),
              value: draw.winnerIndex === null ? t("noWinner") : String(draw.winnerIndex),
            },
            { key: "at", label: t("drawnAt"), value: when(draw.drawnAt) },
          ]}
        />
      )}
      <Heading level={3} size="title">
        {t("auditHeading")}
      </Heading>
      {audit.rows.length === 0 ? (
        <Text tone="muted">{t("auditEmpty")}</Text>
      ) : (
        <DataTable
          caption={t("auditCaption")}
          rows={[...audit.rows]}
          getRowKey={(row, index) => `${row.at}|${row.action}|${String(index)}`}
          columns={columns}
        />
      )}
    </section>
  );
}
