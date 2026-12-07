"use client";

import { useTranslations } from "next-intl";
import type { MemberReachOverview } from "@yourtal/contracts/spambank/reach";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { useMailLocale } from "../mail-ui";

/** What senders paid to reach this person so far. Always flagged as simulated. */
export function ReachEarnings({ overview }: { overview: MemberReachOverview }) {
  const t = useTranslations("spambank.reach");
  const locale = useMailLocale();
  const { earnings } = overview;
  return (
    <Section title={t("earningsHeading")} description={t("earningsIntro")} level={2}>
      <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1" data-testid="reach-earnings">
        <Text as="span" numeric className="text-headline font-semibold">
          {formatMoneyAmount(earnings.totalMinor, earnings.currency, locale)}
        </Text>
        <Text as="span" tone="muted">
          {t("earningsCount", { count: earnings.paidInvoices })}
        </Text>
      </div>
      <Text size="caption" tone="muted">
        {t("simulatedNote")}
      </Text>
    </Section>
  );
}
