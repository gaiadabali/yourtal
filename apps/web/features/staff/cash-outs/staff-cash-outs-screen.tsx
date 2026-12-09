import Link from "next/link";
import type { Route } from "next";
import type { CashRequestState } from "@yourtal/contracts/reward/wallet-cash";
import type {
  CashPayoutStatus,
  StaffCashOutList,
  StaffCashOutRow,
} from "@yourtal/contracts/staff/cash-outs";
import { DataTable } from "@yourtal/ui/data-table";
import { EmptyState } from "@yourtal/ui/empty-state";
import { PageHeader } from "@yourtal/ui/page-header";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";

/** Just the `staff.cashOuts` translator calls this screen makes, so a test can pass a plain `createTranslator`. */
export type CashOutsT = (key: string, values?: Record<string, string>) => string;

const STATES: readonly CashRequestState[] = ["pending", "paid", "refused"];

const REQUEST_TONE = {
  pending: "warning",
  paid: "success",
  refused: "neutral",
} as const satisfies Record<CashRequestState, "warning" | "success" | "neutral">;

const PAYOUT_TONE = {
  transfer_pending: "warning",
  payout_pending: "warning",
  paid: "success",
  failed: "danger",
} as const satisfies Record<CashPayoutStatus, "warning" | "success" | "danger">;

export interface StaffCashOutsScreenProps {
  readonly rows: StaffCashOutList;
  /** The active request-state filter, if any. */
  readonly state: CashRequestState | undefined;
  readonly locale: string;
  /** Translator for `staff.cashOuts`. */
  readonly t: CashOutsT;
}

/** `/staff/cash-outs`: finance's read-only queue of member cash-outs, with each payout's status. */
export function StaffCashOutsScreen({ rows, state, locale, t }: StaffCashOutsScreenProps) {
  const columns = [
    {
      key: "request",
      header: t("columnRequest"),
      cell: (row: StaffCashOutRow) => (
        <code className="break-all text-caption">{row.requestId}</code>
      ),
    },
    {
      key: "member",
      header: t("columnMember"),
      cell: (row: StaffCashOutRow) => <code className="break-all text-caption">{row.userId}</code>,
    },
    {
      key: "amount",
      header: t("columnAmount"),
      cell: (row: StaffCashOutRow) => formatMoneyAmount(row.amountMinor, row.currency, locale),
    },
    {
      key: "state",
      header: t("columnState"),
      cell: (row: StaffCashOutRow) => (
        <StatusBadge status={REQUEST_TONE[row.state]}>{t(`states.${row.state}`)}</StatusBadge>
      ),
    },
    {
      key: "payout",
      header: t("columnPayout"),
      cell: (row: StaffCashOutRow) =>
        row.payoutStatus === null ? (
          <Text as="span" tone="muted">
            {t("noPayout")}
          </Text>
        ) : (
          <StatusBadge status={PAYOUT_TONE[row.payoutStatus]}>
            {t(`payoutStatuses.${row.payoutStatus}`)}
          </StatusBadge>
        ),
    },
    {
      key: "failure",
      header: t("columnFailure"),
      cell: (row: StaffCashOutRow) =>
        row.failureCode === null ? (
          <Text as="span" tone="muted">
            {t("none")}
          </Text>
        ) : (
          <code className="text-caption">{row.failureCode}</code>
        ),
    },
    {
      key: "account",
      header: t("columnAccount"),
      cell: (row: StaffCashOutRow) =>
        row.accountLast4 === null ? (
          <Text as="span" tone="muted">
            {t("none")}
          </Text>
        ) : (
          t("accountEnding", { last4: row.accountLast4 })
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
        {[undefined, ...STATES].map((option) => (
          <Link
            key={option ?? "all"}
            href={
              (option === undefined
                ? "/staff/cash-outs"
                : `/staff/cash-outs?state=${option}`) as Route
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
          getRowKey={(row) => row.requestId}
          columns={columns}
        />
      )}
    </div>
  );
}
