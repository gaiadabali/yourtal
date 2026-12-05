import { getLocale } from "next-intl/server";
import { PageHeader } from "@yourtal/ui/page-header";
import { resolveStudioContext } from "@/features/studio/studio-context";
import { getStudioTranslator, resolveSupportedLocale } from "@/features/studio/studio-i18n";
import { StudioAccessDenied } from "@/features/studio/studio-access-denied";
import { StudioNoBusiness } from "@/features/studio/studio-no-business";
import { StudioChrome } from "@/features/studio/studio-chrome";
import { BoostReportCard } from "@/features/studio/boost/boost-sections";
import { canViewZone } from "@/features/studio/studio-zone-access";
import {
  getBrandReport,
  getCampaignReport,
  getReportsBundle,
} from "@/features/studio/reports/reports-data";
import { ReportsScreen } from "@/features/studio/reports/reports-screen";

/**
 * `/studio/reports`. Reports has no relationship gate of its own
 * (`studio-zone-access.ts`: `relationship: null`) — every role that can view
 * it at all is checked here exactly like every other zone page; which
 * SECTIONS render inside `ReportsScreen` is then a second, finer gate on the
 * business's own advertiser/supplier relationships.
 *
 * Server Component; the only client-adjacent piece in the whole subtree,
 * `reports-campaign-filter.tsx`, turns out not to need `"use client"` either
 * (it is links, not state) — see that file's docstring.
 */
export default async function StudioReportsPage(props: PageProps<"/studio/reports">) {
  const searchParams = await props.searchParams;
  const { current, all, defaultBusinessId } = await resolveStudioContext(searchParams);
  const locale = resolveSupportedLocale(await getLocale());
  const t = getStudioTranslator(locale);

  if (!current) {
    return <StudioNoBusiness locale={locale} />;
  }

  const allowed = current.myRole
    ? canViewZone("reports", current.myRole, current.business.roles)
    : false;
  const selectedCampaignId =
    typeof searchParams.campaign === "string" ? searchParams.campaign : undefined;
  const businessQuery =
    current.business.id === defaultBusinessId ? "" : `?business=${current.business.id}`;
  const campaignsVisible = current.myRole
    ? canViewZone("campaigns", current.myRole, current.business.roles)
    : false;
  const bundle =
    allowed && current.myRole
      ? await getReportsBundle(current.business.id, current.business.displayName, {
          campaigns: campaignsVisible,
          inventory: canViewZone("inventory", current.myRole, current.business.roles),
        })
      : undefined;
  // Each listed campaign's own numbers for the overview table. One that cannot be read
  // degrades to "no report" (a dash) rather than failing the page.
  const campaignReports = bundle
    ? Object.fromEntries(
        await Promise.all(
          bundle.campaigns.map(
            async (campaign) =>
              [
                campaign.id,
                await getCampaignReport(current.business.id, campaign.id).catch(() => null),
              ] as const,
          ),
        ),
      )
    : undefined;
  // The roll-up's split by format; a failure leaves the section out rather than failing the page.
  const brandReport =
    allowed && campaignsVisible
      ? await getBrandReport(current.business.id).catch(() => null)
      : undefined;
  // Real (7.6.a) when a campaign is selected; `undefined` (no panel) when
  // "All campaigns" is selected. A network/server error degrades to `null`
  // (an honest "no report" gap) rather than failing the whole page for one
  // panel — matches `inventory-data.ts`/`billing-data.ts`'s own read paths,
  // which throw and let `error.tsx` catch it, but this one call is a
  // secondary enhancement on an otherwise-working page, not its main data.
  const campaignReport =
    allowed && selectedCampaignId
      ? await getCampaignReport(current.business.id, selectedCampaignId).catch(() => null)
      : undefined;

  return (
    <StudioChrome
      current={current}
      allMemberships={all}
      defaultBusinessId={defaultBusinessId}
      locale={locale}
      header={<PageHeader title={t("zones.reports")} />}
    >
      {allowed && bundle ? (
        <div className="flex flex-col gap-6">
          <ReportsScreen
            bundle={bundle}
            relationships={current.business.roles}
            selectedCampaignId={selectedCampaignId}
            businessQuery={businessQuery}
            campaignReport={campaignReport}
            campaignReports={campaignReports}
            brandReport={brandReport}
            campaignsVisible={campaignsVisible}
            businessName={current.business.displayName}
            roleLabel={current.myRole ? t(`roles.label.${current.myRole}`) : ""}
            locale={locale}
          />
          <BoostReportCard businessId={current.business.id} locale={locale} />
        </div>
      ) : (
        <StudioAccessDenied zoneLabel={t("zones.reports")} locale={locale} />
      )}
    </StudioChrome>
  );
}
