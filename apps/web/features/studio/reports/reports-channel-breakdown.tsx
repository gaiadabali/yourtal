import type { ChannelBreakdownRow } from "@yourtal/contracts/report";
import { KeyValue } from "@yourtal/ui/key-value";
import { getStudioTranslator, type SupportedLocale } from "../studio-i18n";

export interface ReportsChannelBreakdownProps {
  /** Absent or empty when the API sends no breakdown (the switch is off): nothing is drawn. */
  rows: readonly ChannelBreakdownRow[] | undefined;
  locale: SupportedLocale;
}

/**
 * "Channels in this plan": how many code entries came through each channel of the campaign, TV
 * and radio apart. A count under the cohort floor arrives as `null` and reads as hidden, the same
 * way a hidden cohort does elsewhere on the report, never as a zero.
 */
export function ReportsChannelBreakdown({ rows, locale }: ReportsChannelBreakdownProps) {
  const t = getStudioTranslator(locale);
  if (rows === undefined || rows.length === 0) return null;

  return (
    <section
      aria-label={t("reports.channelBreakdown.caption")}
      className="mt-4 flex flex-col gap-2"
    >
      <h3 className="text-label font-sans text-fg">{t("reports.channelBreakdown.title")}</h3>
      <p className="text-body-sm text-fg-muted">{t("reports.channelBreakdown.intro")}</p>
      <KeyValue
        items={rows.map((row) => ({
          key: `${row.channel}:${row.medium ?? "none"}`,
          label:
            row.channel === "broadcast_response" && row.medium !== null
              ? t(`reports.channelBreakdown.${row.medium}`)
              : t(`reports.channel.${row.channel}`),
          value: row.redemptions === null ? t("reports.channelBreakdown.hidden") : row.redemptions,
        }))}
      />
    </section>
  );
}
