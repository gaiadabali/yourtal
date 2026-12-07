import { useLocale, useTranslations } from "next-intl";
import type { TenderAward } from "@yourtal/contracts/tender/tender";
import type { Region } from "@yourtal/contracts/region";
import { Badge } from "@yourtal/ui/badge";
import { Heading } from "@yourtal/ui/heading";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen } from "@/features/offers/offers-format";

export interface TenderAwardVoucherProps {
  award: TenderAward;
  region: Region;
  /** The level of the voucher's title: 2 under a page title, 3 under a section heading. */
  headingLevel?: 2 | 3;
}

/** A voucher an accepted offer became: its worth, its code, and the "simulated" label. */
export function TenderAwardVoucher({ award, region, headingLevel = 3 }: TenderAwardVoucherProps) {
  const t = useTranslations("tender.voucher");
  const locale = useLocale();
  return (
    <article
      className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-4"
      data-testid="tender-voucher"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <Heading level={headingLevel} size="title">
          {award.title}
        </Heading>
        <Badge variant={award.state === "ready" ? "success" : "secondary"}>
          {t(`state.${award.state}`)}
        </Badge>
      </div>
      <Text size="body-sm" tone="muted">
        {t("from", { business: award.businessName })}
      </Text>
      <Text className="font-semibold">
        {t("worth", { value: formatMinor(award.faceValueMinor, award.currency, locale) })}
      </Text>
      <Text size="body-sm">
        {t("code")}:{" "}
        <code className="font-mono font-semibold text-fg" data-testid="voucher-code">
          {award.code}
        </code>
      </Text>
      <Text size="caption" tone="muted">
        {t("useBy", { date: formatWhen(award.expiresAt, locale, region) })}
      </Text>
      <Badge variant="warning" className="self-start">
        {t("simulated")}
      </Badge>
    </article>
  );
}
