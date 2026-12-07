import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { LibraryMatch } from "@yourtal/contracts/library/library-search";
import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import { Badge } from "@yourtal/ui/badge";
import { Card, CardContent } from "@yourtal/ui/card";
import { Text } from "@yourtal/ui/text";
import { formatMinor } from "@/features/offers/offers-format";

/**
 * One coupon in the discount library. Worth first (what it is worth, in the coupon's own
 * currency), then the price in points, then "In your area" when an outlet is nearby.
 */
export function LibraryCard({ match }: { match: LibraryMatch }) {
  const t = useTranslations("library");
  const locale = useLocale();
  const points = formatPointsIn(
    locale === "id-ID" ? "id-ID" : "en-AU",
    asDisplayPoints(match.pricePoints),
  );
  return (
    <Card variant="interactive" data-testid="library-card">
      <CardContent className="flex flex-col gap-2 p-4">
        <Text className="text-title font-semibold" data-testid="library-worth">
          {t("worth", { value: formatMinor(match.faceValueMinor, match.currency, locale) })}
        </Text>
        <Text size="body-sm" className="font-medium">
          <Link
            href={`/store/${match.listingId}`}
            aria-label={t("viewCouponFor", { title: match.title })}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {match.title}
          </Link>
        </Text>
        <Text size="caption" tone="muted">
          {t("from", { merchant: match.merchantName })}
        </Text>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <Text as="span" size="body-sm" className="font-semibold" data-testid="library-points">
            {points}
          </Text>
          {match.inYourArea ? <Badge variant="secondary">{t("inYourArea")}</Badge> : null}
        </div>
      </CardContent>
    </Card>
  );
}
