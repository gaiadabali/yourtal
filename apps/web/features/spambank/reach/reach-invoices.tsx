"use client";

import { useTranslations } from "next-intl";
import type { MemberInvoice, ReachInvoiceStatus } from "@yourtal/contracts/spambank/reach";
import { DataTable } from "@yourtal/ui/data-table";
import { Section } from "@yourtal/ui/section";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { Text } from "@yourtal/ui/text";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { dayDate } from "../mail-format";
import { useMailLocale } from "../mail-ui";

const TONE = {
  open: "info",
  paid: "success",
  expired: "neutral",
  void: "neutral",
} as const satisfies Record<ReachInvoiceStatus, "info" | "success" | "neutral">;

/** Invoices raised for senders of this person's mail, newest first as the API sends them. */
export function ReachInvoices({ invoices }: { invoices: readonly MemberInvoice[] }) {
  const t = useTranslations("spambank.reach");
  const locale = useMailLocale();

  const when = (row: MemberInvoice): string => {
    if (row.status === "paid") return t("paidOn", { date: dayDate(row.paidAt, locale) });
    if (row.status === "open") return t("expiresOn", { date: dayDate(row.expiresAt, locale) });
    if (row.status === "expired") return t("expiredOn", { date: dayDate(row.expiresAt, locale) });
    return t("sentOn", { date: dayDate(row.issuedAt, locale) });
  };

  return (
    <Section title={t("invoicesHeading")} description={t("invoicesIntro")} level={2}>
      {invoices.length === 0 ? (
        <Text tone="muted" data-testid="reach-invoices-empty">
          {t("invoicesEmpty")}
        </Text>
      ) : (
        <DataTable
          caption={t("invoicesCaption")}
          rows={[...invoices]}
          getRowKey={(row) => row.ref}
          data-testid="reach-invoices"
          columns={[
            {
              key: "sender",
              header: t("columnSender"),
              cell: (row) => <span className="break-all font-medium">{row.senderDomain}</span>,
            },
            {
              key: "price",
              header: t("columnPrice"),
              cell: (row) => (
                <span className="tabular-nums">
                  {formatMoneyAmount(row.amountMinor, row.currency, locale)}
                </span>
              ),
            },
            {
              key: "status",
              header: t("columnStatus"),
              cell: (row) => (
                <div className="flex flex-col items-start gap-1">
                  <StatusBadge status={TONE[row.status]}>
                    {t(`invoiceStatus.${row.status}`)}
                  </StatusBadge>
                  {row.status === "paid" ? (
                    <Text as="span" size="caption" tone="muted">
                      {row.released ? t("released") : t("releasing")}
                    </Text>
                  ) : null}
                </div>
              ),
            },
            { key: "when", header: t("columnDate"), cell: when },
          ]}
        />
      )}
    </Section>
  );
}
