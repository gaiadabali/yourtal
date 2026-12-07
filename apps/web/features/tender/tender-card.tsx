import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { MemberTender } from "@yourtal/contracts/tender/tender";
import { Badge } from "@yourtal/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen } from "@/features/offers/offers-format";

const STATE_VARIANT = {
  open: "success",
  accepted: "default",
  expired: "secondary",
  withdrawn: "secondary",
} as const;

/** One of the member's tenders in a list: what they want, their budget, and how many offers. */
export function TenderCard({ tender }: { tender: MemberTender }) {
  const t = useTranslations("tender");
  const locale = useLocale();
  return (
    <Card variant="interactive" data-testid="tender-card">
      <CardHeader>
        <CardTitle as="h3">
          <Link
            href={`/tenders/${tender.tenderId}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {tender.title}
          </Link>
        </CardTitle>
        <Text size="body-sm" tone="muted">
          {t(`category.${tender.category}`)}
          {tender.district ? ` · ${t("area", { area: tender.district })}` : ""}
        </Text>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Text size="body-sm">
          {t("budget", {
            min: formatMinor(tender.budgetMinMinor, tender.currency, locale),
            max: formatMinor(tender.budgetMaxMinor, tender.currency, locale),
          })}
        </Text>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={STATE_VARIANT[tender.state]}>{t(`state.${tender.state}`)}</Badge>
          <Text as="span" size="body-sm" tone="muted">
            {t("offerCount", { count: tender.offers.length })} ·{" "}
            {t("closes", { date: formatWhen(tender.closesAt, locale, tender.region) })}
          </Text>
        </div>
      </CardContent>
    </Card>
  );
}
