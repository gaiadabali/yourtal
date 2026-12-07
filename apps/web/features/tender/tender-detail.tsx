import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { MemberTender } from "@yourtal/contracts/tender/tender";
import { Badge } from "@yourtal/ui/badge";
import { Heading } from "@yourtal/ui/heading";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen } from "@/features/offers/offers-format";
import { TenderOffers } from "./tender-offers";

/** One tender: what was asked, and the offers (the client island owns accept and the voucher). */
export function TenderDetail({ tender }: { tender: MemberTender }) {
  const t = useTranslations("tender");
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <Link href="/tenders" className="text-label text-accent-text hover:underline">
          {t("back")}
        </Link>
        <Heading level={1} size="headline">
          {tender.title}
        </Heading>
        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={tender.state === "open" ? "success" : "secondary"}>
            {t(`state.${tender.state}`)}
          </Badge>
          <Text as="span" size="body-sm" tone="muted">
            {t(`category.${tender.category}`)}
            {tender.district ? ` · ${t("area", { area: tender.district })}` : ""}
          </Text>
        </div>
        <Text size="body-sm">
          {t("budget", {
            min: formatMinor(tender.budgetMinMinor, tender.currency, locale),
            max: formatMinor(tender.budgetMaxMinor, tender.currency, locale),
          })}{" "}
          · {t("closes", { date: formatWhen(tender.closesAt, locale, tender.region) })}
        </Text>
      </header>
      <TenderOffers tender={tender} />
    </div>
  );
}
