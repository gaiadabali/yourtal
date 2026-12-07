import { useLocale, useTranslations } from "next-intl";
import type { OpenTenderList } from "@yourtal/contracts/tender/tender";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Heading } from "@yourtal/ui/heading";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen, regionOfCurrency } from "@/features/offers/offers-format";
import { TenderBidPanel } from "./tender-bid-panel";

export interface TendersScreenProps {
  data: OpenTenderList;
  businessId: string;
  /** From `TENDER_CATEGORIES`, passed in so no client file imports the Zod contract. */
  categories: readonly string[];
  /** The category filter in the URL, if any. */
  category?: string;
  canEdit: boolean;
}

/** Studio → Tenders: what members are about to buy, and this business's offer on each. */
export function TendersScreen({
  data,
  businessId,
  categories,
  category = "",
  canEdit,
}: TendersScreenProps) {
  const t = useTranslations("tender");
  const locale = useLocale();
  return (
    <div className="flex flex-col gap-6">
      <form method="get" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="business" value={businessId} />
        <NativeSelect name="category" label={t("studio.filter.category")} defaultValue={category}>
          <option value="">{t("studio.filter.all")}</option>
          {categories.map((value) => (
            <option key={value} value={value}>
              {t(`category.${value}`)}
            </option>
          ))}
        </NativeSelect>
        <Button type="submit" variant="secondary">
          {t("studio.filter.apply")}
        </Button>
      </form>

      <section aria-labelledby="studio-tenders-list" className="flex flex-col gap-3">
        <Heading id="studio-tenders-list" level={2} size="title">
          {t("studio.listHeading")}
        </Heading>
        {data.tenders.length === 0 ? (
          <EmptyState
            title={t("studio.empty.title")}
            description={t("studio.empty.body")}
            headingLevel={3}
          />
        ) : (
          <ul className="grid gap-4 lg:grid-cols-2">
            {data.tenders.map((tender) => (
              <li key={tender.tenderId} className="flex flex-col">
                <Card className="h-full" data-testid="studio-tender">
                  <CardHeader>
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <CardTitle as="h3">{tender.title}</CardTitle>
                      {tender.open ? null : <Badge variant="secondary">{t("studio.closed")}</Badge>}
                    </div>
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
                    <Text size="body-sm" tone="muted">
                      {t("closes", {
                        date: formatWhen(
                          tender.closesAt,
                          locale,
                          regionOfCurrency(tender.currency),
                        ),
                      })}{" "}
                      · {t("offerCount", { count: tender.offerCount })}
                    </Text>
                    <TenderBidPanel tender={tender} businessId={businessId} canEdit={canEdit} />
                  </CardContent>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
