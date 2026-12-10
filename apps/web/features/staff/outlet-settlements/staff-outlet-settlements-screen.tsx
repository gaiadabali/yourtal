"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import type { Route } from "next";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import {
  OUTLET_SETTLEMENT_STATES,
  type OutletSettlementState,
  type StaffOutletSettlement,
} from "@yourtal/contracts/reward/outlet-settlement";
import { Button } from "@yourtal/ui/button";
import { DataTable } from "@yourtal/ui/data-table";
import { EmptyState } from "@yourtal/ui/empty-state";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { PageHeader } from "@yourtal/ui/page-header";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";
import { approveOutletSettlementAction } from "./staff-outlet-settlements-actions";

const TONE = {
  open: "warning",
  approved: "info",
  paid: "success",
  failed: "danger",
  account_needed: "warning",
} as const satisfies Record<OutletSettlementState, "warning" | "info" | "success" | "danger">;

/** A row finance can still push through. */
const APPROVABLE: readonly OutletSettlementState[] = ["open", "failed", "account_needed"];

export interface StaffOutletSettlementsScreenProps {
  readonly rows: readonly StaffOutletSettlement[];
  /** The active state filter, if any. */
  readonly state: OutletSettlementState | undefined;
}

/** `/staff/outlet-settlements` (WP2-T5): finance's queue of partner outlet settlements, with Approve. */
export function StaffOutletSettlementsScreen({
  rows: initial,
  state,
}: StaffOutletSettlementsScreenProps) {
  const t = useTranslations("staff.outletSettlements");
  const format = useFormatter();
  const locale = useLocale();
  const [rows, setRows] = useState(initial);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errors, setErrors] = useState<Readonly<Record<string, string>>>({});
  const [isPending, startTransition] = useTransition();

  const date = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeZone: "UTC" });
  const money = (minor: number, row: StaffOutletSettlement) =>
    formatMoneyAmount(minor, row.currency, locale);

  function approve(row: StaffOutletSettlement) {
    setBusyId(row.settlementId);
    setErrors((prev) => ({ ...prev, [row.settlementId]: "" }));
    startTransition(() => {
      void approveOutletSettlementAction(row.settlementId).then((result) => {
        setBusyId(null);
        if (result.ok) {
          setRows((prev) =>
            prev.map((r) => (r.settlementId === row.settlementId ? result.settlement : r)),
          );
          return;
        }
        const message =
          result.status === 403
            ? t("errors.forbidden")
            : result.code === "feature_off"
              ? t("errors.feature_off")
              : t("errors.failed");
        setErrors((prev) => ({ ...prev, [row.settlementId]: message }));
      });
    });
  }

  const columns = [
    {
      key: "business",
      header: t("columnBusiness"),
      cell: (row: StaffOutletSettlement) => (
        <code className="text-caption" title={row.businessId}>
          {row.businessId.slice(0, 8)}
        </code>
      ),
    },
    {
      key: "outlet",
      header: t("columnOutlet"),
      cell: (row: StaffOutletSettlement) => row.outletName,
    },
    {
      key: "week",
      header: t("columnWeek"),
      cell: (row: StaffOutletSettlement) =>
        t("week", { from: date(row.periodStart), to: date(row.periodEnd) }),
    },
    {
      key: "spend",
      header: t("columnSpend"),
      cell: (row: StaffOutletSettlement) => money(row.spendMinor, row),
    },
    {
      key: "uplift",
      header: t("columnUplift"),
      cell: (row: StaffOutletSettlement) => money(row.upliftMinor, row),
    },
    {
      key: "total",
      header: t("columnTotal"),
      cell: (row: StaffOutletSettlement) => (
        <span className="font-medium">{money(row.totalMinor, row)}</span>
      ),
    },
    {
      key: "state",
      header: t("columnState"),
      cell: (row: StaffOutletSettlement) => (
        <div className="flex flex-col gap-1">
          <StatusBadge status={TONE[row.state]}>{t(`states.${row.state}`)}</StatusBadge>
          {row.state === "paid" && row.transferRef !== null ? (
            <code className="break-all text-caption">
              {t("reference", { ref: row.transferRef })}
            </code>
          ) : null}
          {row.failureReason !== null && row.state === "failed" ? (
            <Text as="span" size="body-sm" tone="muted">
              {row.failureReason}
            </Text>
          ) : null}
        </div>
      ),
    },
    {
      key: "actions",
      header: t("columnActions"),
      cell: (row: StaffOutletSettlement) => (
        <div className="flex flex-col gap-1">
          {APPROVABLE.includes(row.state) ? (
            <Button
              size="sm"
              disabled={busyId !== null || isPending}
              aria-label={t("approveLabel", { outlet: row.outletName })}
              onClick={() => approve(row)}
            >
              {busyId === row.settlementId ? t("approving") : t("approve")}
            </Button>
          ) : null}
          {(errors[row.settlementId] ?? "") === "" ? null : (
            <p role="alert" className="font-sans text-body-sm text-danger-solid">
              {errors[row.settlementId]}
            </p>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title={t("title")} description={t("intro")} />
      <nav aria-label={t("filterLabel")} className="flex flex-wrap items-center gap-2">
        <Text as="span" size="body-sm" tone="muted">
          {t("filterLabel")}
        </Text>
        {[undefined, ...OUTLET_SETTLEMENT_STATES].map((option) => (
          <Link
            key={option ?? "all"}
            href={
              (option === undefined
                ? "/staff/outlet-settlements"
                : `/staff/outlet-settlements?state=${option}`) as Route
            }
            aria-current={option === state ? "page" : undefined}
            className={
              option === state
                ? "rounded-pill bg-surface-sunken px-3 py-1 text-body-sm font-medium text-fg"
                : "rounded-pill px-3 py-1 text-body-sm text-accent-text underline"
            }
          >
            {option === undefined ? t("filterAll") : t(`states.${option}`)}
          </Link>
        ))}
      </nav>
      {rows.length === 0 ? (
        <EmptyState title={t("emptyTitle")} description={t("emptyDescription")} />
      ) : (
        <DataTable
          caption={t("caption")}
          rows={[...rows]}
          getRowKey={(row) => row.settlementId}
          columns={columns}
        />
      )}
    </div>
  );
}
