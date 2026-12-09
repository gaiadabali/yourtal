import Link from "next/link";
import type { Route } from "next";
import { useFormatter, useTranslations } from "next-intl";
import {
  COMPETITION_JURISDICTIONS,
  type CompetitionAudit,
} from "@yourtal/contracts/competition/competition";
import type {
  StaffCompetition,
  StaffCompetitionList,
} from "@yourtal/contracts/competition/god-draw";
import type { StaffRole } from "@yourtal/contracts/staff/session";
import { DataTable } from "@yourtal/ui/data-table";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Heading } from "@yourtal/ui/heading";
import { Notice } from "@yourtal/ui/notice";
import { PageHeader } from "@yourtal/ui/page-header";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";
import { formatStaffTime } from "../staff-time";
import { canDrawGodDraw, competitionStateKey } from "./staff-competition-labels";
import { StaffCompetitionDetail } from "./staff-competition-detail";
import { StaffGodDrawButton } from "./staff-god-draw-button";
import { StaffGodDrawForm } from "./staff-god-draw-form";
import { StaffPermitForm } from "./staff-permit-form";

const STATE_TONE = {
  open: "success",
  closedUndrawn: "warning",
  drawn: "info",
  cancelled: "neutral",
} as const;

export interface StaffCompetitionsScreenProps {
  readonly list: StaffCompetitionList;
  /** The viewer's staff roles. `admin` unlocks the edit forms: a courtesy, the API is the real gate. */
  readonly roles: readonly StaffRole[];
  /** The competition whose audit is open; `null` when asked for but not found, `undefined` for none. */
  readonly audit?: CompetitionAudit | null | undefined;
  /** Injected so tests do not depend on the clock. */
  readonly now?: number;
}

/** `/staff/competitions`: every competition, its audit trail, permit editing and GOD's draw actions. */
export function StaffCompetitionsScreen({
  list,
  roles,
  audit,
  now = Date.now(),
}: StaffCompetitionsScreenProps) {
  const t = useTranslations("staff.competitions");
  const format = useFormatter();
  const isAdmin = roles.includes("admin");
  const godActions = isAdmin && list.godDraw.enabled;

  const columns = [
    {
      key: "title",
      header: t("columnCompetition"),
      cell: (row: StaffCompetition) => (
        <span className="flex flex-col gap-1">
          <Link
            href={`/staff/competitions?competition=${row.competitionId}` as Route}
            aria-label={t("viewAudit", { title: row.title })}
            className="text-accent-text underline"
          >
            {row.title}
          </Link>
          {row.promoter === "god" ? (
            <StatusBadge status="info">{t("godMarker")}</StatusBadge>
          ) : null}
        </span>
      ),
    },
    {
      key: "business",
      header: t("columnBusiness"),
      cell: (row: StaffCompetition) => (
        <span className="flex flex-col gap-1">
          <span>{row.businessName}</span>
          <code className="break-all text-caption">{row.businessId}</code>
        </span>
      ),
    },
    {
      key: "jurisdiction",
      header: t("columnJurisdiction"),
      cell: (row: StaffCompetition) => t(`jurisdiction.${row.jurisdiction}`),
    },
    {
      key: "mode",
      header: t("columnMode"),
      cell: (row: StaffCompetition) => t(`modes.${row.mode}`),
    },
    {
      key: "state",
      header: t("columnState"),
      cell: (row: StaffCompetition) => {
        const key = competitionStateKey(row, now);
        return <StatusBadge status={STATE_TONE[key]}>{t(`states.${key}`)}</StatusBadge>;
      },
    },
    { key: "entries", header: t("columnEntries"), cell: (row: StaffCompetition) => row.entryCount },
    {
      key: "window",
      header: t("columnWindow"),
      cell: (row: StaffCompetition) =>
        t("window", {
          opens: formatStaffTime(format, row.opensAt, row.region),
          closes: formatStaffTime(format, row.closesAt, row.region),
        }),
    },
    ...(godActions
      ? [
          {
            key: "actions",
            header: t("columnActions"),
            cell: (row: StaffCompetition) =>
              canDrawGodDraw(row, now) ? (
                <StaffGodDrawButton competitionId={row.competitionId} title={row.title} />
              ) : null,
          },
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-8">
      <PageHeader title={t("title")} description={t("intro")} />
      {list.competitions.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : (
        <DataTable
          caption={t("caption")}
          rows={[...list.competitions]}
          getRowKey={(row) => row.competitionId}
          columns={columns}
        />
      )}
      {audit === null ? <Notice tone="warning">{t("auditNotFound")}</Notice> : null}
      {audit ? <StaffCompetitionDetail audit={audit} /> : null}
      {isAdmin ? (
        <section aria-labelledby="comp-permits" className="flex flex-col gap-3">
          <Heading id="comp-permits" level={2} size="title">
            {t("permits.heading")}
          </Heading>
          <Text tone="muted">{t("permits.intro")}</Text>
          <StaffPermitForm jurisdictions={COMPETITION_JURISDICTIONS} />
        </section>
      ) : null}
      {godActions ? (
        <section aria-labelledby="comp-god" className="flex flex-col gap-3">
          <Heading id="comp-god" level={2} size="title">
            {t("godDraw.heading")}
          </Heading>
          <Notice tone="info">{t("godDraw.demoNote")}</Notice>
          <StaffGodDrawForm jurisdictions={COMPETITION_JURISDICTIONS} />
        </section>
      ) : null}
    </div>
  );
}
