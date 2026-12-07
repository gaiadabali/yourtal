import { getLocale, getTranslations } from "next-intl/server";
import { TENDER_CATEGORIES } from "@yourtal/contracts/tender/tender";
import { ErrorState } from "@yourtal/ui/error-state";
import { Notice } from "@yourtal/ui/notice";
import { PageHeader } from "@yourtal/ui/page-header";
import { isForbidden } from "@/features/offers/offers-result";
import { resolveStudioContext } from "@/features/studio/studio-context";
import { getStudioTranslator, resolveSupportedLocale } from "@/features/studio/studio-i18n";
import { StudioAccessDenied } from "@/features/studio/studio-access-denied";
import { StudioNoBusiness } from "@/features/studio/studio-no-business";
import { StudioChrome } from "@/features/studio/studio-chrome";
import { canEditZone, canViewZone } from "@/features/studio/studio-zone-access";
import { listOpenTenders } from "@/features/studio/tenders/studio-tenders-data";
import { TendersScreen } from "@/features/studio/tenders/tenders-screen";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * `/studio/tenders` (docs/16 AA). Gated like Inventory: bids run through the listing resource, and
 * only a business with a counter may bid (the API answers 403 `tender_not_a_counter_business`).
 */
export default async function StudioTendersPage(props: PageProps<"/studio/tenders">) {
  const searchParams = await props.searchParams;
  const { current, all, defaultBusinessId } = await resolveStudioContext(searchParams);
  const locale = resolveSupportedLocale(await getLocale());
  const t = getStudioTranslator(locale);

  if (!current) return <StudioNoBusiness locale={locale} />;

  const { business, myRole } = current;
  const allowed = myRole ? canViewZone("tenders", myRole, business.roles) : false;
  const canEdit = myRole ? canEditZone("tenders", myRole, business.roles) : false;
  const tt = await getTranslations("tender");
  const requested = first(searchParams["category"]);
  const category = TENDER_CATEGORIES.find((value) => value === requested);
  const result = allowed ? await listOpenTenders(business.id, category) : null;

  return (
    <StudioChrome
      current={current}
      allMemberships={all}
      defaultBusinessId={defaultBusinessId}
      locale={locale}
      header={<PageHeader title={t("zones.tenders")} description={tt("studio.intro")} />}
    >
      {!allowed ? (
        <StudioAccessDenied zoneLabel={t("zones.tenders")} locale={locale} />
      ) : result?.ok ? (
        <TendersScreen
          data={result.data}
          businessId={business.id}
          categories={TENDER_CATEGORIES}
          {...(category === undefined ? {} : { category })}
          canEdit={canEdit}
        />
      ) : result && isForbidden(result.error) ? (
        <Notice tone="info">{tt("studio.notCounter")}</Notice>
      ) : (
        <ErrorState
          title={tt("studio.title")}
          description={tt("studio.loadFailed")}
          headingLevel={2}
        />
      )}
    </StudioChrome>
  );
}
