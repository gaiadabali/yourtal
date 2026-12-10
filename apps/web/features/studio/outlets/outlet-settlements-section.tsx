import Link from "next/link";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import type {
  OutletSettlement,
  OutletSettlementState,
  StudioOutletSettlements,
} from "@yourtal/contracts/reward/outlet-settlement";
import { EmptyState } from "@yourtal/ui/empty-state";
import { formatCashAmount } from "@yourtal/ui/money-amount";
import { Notice } from "@yourtal/ui/notice";
import { Section } from "@yourtal/ui/section";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";

const TONE = {
  open: "info",
  approved: "info",
  paid: "success",
  failed: "danger",
  account_needed: "warning",
} as const satisfies Record<OutletSettlementState, "info" | "success" | "danger" | "warning">;

export interface OutletSettlementsSectionProps {
  settlements: StudioOutletSettlements;
}

/** Studio → Outlets → Settlements (WP2-T5): what each outlet's week paid out to the business. Nothing while the feature is off. */
export function OutletSettlementsSection({ settlements }: OutletSettlementsSectionProps) {
  const t = useTranslations("studio.outlets.settlements");
  const format = useFormatter();
  const locale = useLocale();
  if (!settlements.available) return null;

  const date = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: "medium", timeZone: "UTC" });
  const money = (minor: number, row: OutletSettlement) =>
    formatCashAmount(minor, row.currency, locale);

  return (
    <Section title={t("title")} description={t("intro")} level={2}>
      {settlements.accountNeeded ? (
        <Notice tone="warning">
          {t("accountNeeded")}{" "}
          <Link href="/studio/billing" className="underline">
            {t("accountNeededLink")}
          </Link>
        </Notice>
      ) : null}
      {settlements.settlements.length === 0 ? (
        <EmptyState title={t("empty.title")} description={t("empty.body")} headingLevel={3} />
      ) : (
        <ul className="grid gap-3 lg:grid-cols-2">
          {settlements.settlements.map((row) => (
            <li
              key={row.settlementId}
              className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Text as="span" className="font-medium">
                  {row.outletName}
                </Text>
                <StatusBadge status={TONE[row.state]}>{t(`states.${row.state}`)}</StatusBadge>
              </div>
              <Text size="body-sm" tone="muted">
                {t("week", { from: date(row.periodStart), to: date(row.periodEnd) })}
              </Text>
              <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-body-sm">
                <dt>{t("spend")}</dt>
                <dd className="text-numeric">{money(row.spendMinor, row)}</dd>
                <dt>{t("uplift")}</dt>
                <dd className="text-numeric">{money(row.upliftMinor, row)}</dd>
                <dt className="font-medium">{t("total")}</dt>
                <dd className="text-numeric font-medium">{money(row.totalMinor, row)}</dd>
              </dl>
              {row.state === "paid" && row.transferRef !== null ? (
                <Text size="body-sm" tone="muted">
                  {t("reference", { ref: row.transferRef })}
                </Text>
              ) : null}
              {row.state === "failed" && row.failureReason !== null ? (
                <Text size="body-sm" tone="muted">
                  {row.failureReason}
                </Text>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}
