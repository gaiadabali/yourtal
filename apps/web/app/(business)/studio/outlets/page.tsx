import { getLocale, getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageHeader } from "@yourtal/ui/page-header";
import { resolveStudioContext } from "@/features/studio/studio-context";
import { getStudioTranslator, resolveSupportedLocale } from "@/features/studio/studio-i18n";
import { StudioAccessDenied } from "@/features/studio/studio-access-denied";
import { StudioNoBusiness } from "@/features/studio/studio-no-business";
import { StudioChrome } from "@/features/studio/studio-chrome";
import { canEditZone, canViewZone } from "@/features/studio/studio-zone-access";
import { listStudioOutlets } from "@/features/studio/outlets/outlets-data";
import { OutletsScreen } from "@/features/studio/outlets/outlets-screen";
import { listStudioOutletSettlements } from "@/features/studio/outlets/settlements-data";
import { OutletSettlementsSection } from "@/features/studio/outlets/outlet-settlements-section";

/**
 * `/studio/outlets` (WP2-T2): the business's partner outlets. Owner and admin only, like Team. The
 * server enforces it; this only spares a role a page that would refuse them.
 */
export default async function StudioOutletsPage(props: PageProps<"/studio/outlets">) {
  const searchParams = await props.searchParams;
  const { current, all, defaultBusinessId } = await resolveStudioContext(searchParams);
  const locale = resolveSupportedLocale(await getLocale());
  const t = getStudioTranslator(locale);

  if (!current) return <StudioNoBusiness locale={locale} />;

  const { business, myRole } = current;
  const allowed = myRole ? canViewZone("outlets", myRole, business.roles) : false;
  const canEdit = myRole ? canEditZone("outlets", myRole, business.roles) : false;
  const australian = business.region === "AU";
  const to = await getTranslations("studio.outlets");
  const result = allowed && australian ? await listStudioOutlets(business.id) : null;
  // Settlements are a side section: if they fail to load, the outlets page still works.
  const settlements =
    result?.ok && result.data.available ? await listStudioOutletSettlements(business.id) : null;

  return (
    <StudioChrome
      current={current}
      allMemberships={all}
      defaultBusinessId={defaultBusinessId}
      locale={locale}
      header={<PageHeader title={t("zones.outlets")} description={to("intro")} />}
    >
      {!allowed ? (
        <StudioAccessDenied zoneLabel={t("zones.outlets")} locale={locale} />
      ) : result === null || result.ok ? (
        <OutletsScreen
          available={result?.data.available ?? false}
          australian={australian}
          outlets={result?.data.outlets ?? []}
          businessId={business.id}
          canEdit={canEdit}
        >
          {settlements?.ok ? <OutletSettlementsSection settlements={settlements.data} /> : null}
        </OutletsScreen>
      ) : (
        <ErrorState title={t("zones.outlets")} description={to("loadFailed")} headingLevel={2} />
      )}
    </StudioChrome>
  );
}
