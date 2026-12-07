import { getLocale, getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageHeader } from "@yourtal/ui/page-header";
import { resolveStudioContext } from "@/features/studio/studio-context";
import { getStudioTranslator, resolveSupportedLocale } from "@/features/studio/studio-i18n";
import { StudioAccessDenied } from "@/features/studio/studio-access-denied";
import { StudioNoBusiness } from "@/features/studio/studio-no-business";
import { StudioChrome } from "@/features/studio/studio-chrome";
import { canEditZone, canViewZone } from "@/features/studio/studio-zone-access";
import { listStudioCompetitions } from "@/features/studio/competitions/competitions-data";
import { offeredJurisdictions } from "@/features/studio/competitions/competition-jurisdictions";
import { CompetitionsScreen } from "@/features/studio/competitions/competitions-screen";

/**
 * `/studio/competitions` (docs/16 AA). Gated like Campaigns: competitions run through the campaign
 * resource. The server enforces it; this only spares a role a page that would refuse them.
 */
export default async function StudioCompetitionsPage(props: PageProps<"/studio/competitions">) {
  const searchParams = await props.searchParams;
  const { current, all, defaultBusinessId } = await resolveStudioContext(searchParams);
  const locale = resolveSupportedLocale(await getLocale());
  const t = getStudioTranslator(locale);

  if (!current) return <StudioNoBusiness locale={locale} />;

  const { business, myRole } = current;
  const allowed = myRole ? canViewZone("competitions", myRole, business.roles) : false;
  const canEdit = myRole ? canEditZone("competitions", myRole, business.roles) : false;
  const tc = await getTranslations("competitions");
  const result = allowed ? await listStudioCompetitions(business.id) : null;

  return (
    <StudioChrome
      current={current}
      allMemberships={all}
      defaultBusinessId={defaultBusinessId}
      locale={locale}
      header={<PageHeader title={t("zones.competitions")} description={tc("studio.intro")} />}
    >
      {!allowed ? (
        <StudioAccessDenied zoneLabel={t("zones.competitions")} locale={locale} />
      ) : result?.ok ? (
        <CompetitionsScreen
          data={result.data}
          businessId={business.id}
          jurisdictions={offeredJurisdictions(
            business.region,
            result.data.availability.mode,
            result.data.availability.permittedJurisdictions,
          )}
          nowMs={Date.now()}
          canEdit={canEdit}
        />
      ) : (
        <ErrorState
          title={tc("studio.title")}
          description={tc("studio.loadFailed")}
          headingLevel={2}
        />
      )}
    </StudioChrome>
  );
}
