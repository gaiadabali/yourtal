import { getLocale, getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageHeader } from "@yourtal/ui/page-header";
import { resolveStudioContext } from "@/features/studio/studio-context";
import { getStudioTranslator, resolveSupportedLocale } from "@/features/studio/studio-i18n";
import { StudioAccessDenied } from "@/features/studio/studio-access-denied";
import { StudioNoBusiness } from "@/features/studio/studio-no-business";
import { StudioChrome } from "@/features/studio/studio-chrome";
import { canEditZone, canViewZone } from "@/features/studio/studio-zone-access";
import { listStudioHandovers } from "@/features/studio/handovers/handovers-data";
import { HandoversScreen } from "@/features/studio/handovers/handovers-screen";

/**
 * `/studio/handovers` (WP3-T6). Gated like Campaigns, the resource freebies, gifts and prizes run
 * through. The server enforces it; this only spares a role a page that would refuse them.
 */
export default async function StudioHandoversPage(props: PageProps<"/studio/handovers">) {
  const searchParams = await props.searchParams;
  const { current, all, defaultBusinessId } = await resolveStudioContext(searchParams);
  const locale = resolveSupportedLocale(await getLocale());
  const t = getStudioTranslator(locale);

  if (!current) return <StudioNoBusiness locale={locale} />;

  const { business, myRole } = current;
  const allowed = myRole ? canViewZone("handovers", myRole, business.roles) : false;
  const canEdit = myRole ? canEditZone("handovers", myRole, business.roles) : false;
  const th = await getTranslations("studioHandovers");
  // All three stages up front, so switching tabs is instant and "Mark as sent" moves a row on refresh.
  const results = allowed
    ? await Promise.all([
        listStudioHandovers(business.id, "to_send"),
        listStudioHandovers(business.id, "sent"),
        listStudioHandovers(business.id, "done"),
      ])
    : null;
  const [toSend, sent, done] = results ?? [];

  return (
    <StudioChrome
      current={current}
      allMemberships={all}
      defaultBusinessId={defaultBusinessId}
      locale={locale}
      header={<PageHeader title={t("zones.handovers")} description={th("intro")} />}
    >
      {!allowed ? (
        <StudioAccessDenied zoneLabel={t("zones.handovers")} locale={locale} />
      ) : toSend?.ok && sent?.ok && done?.ok ? (
        <HandoversScreen
          available={toSend.data.available && sent.data.available && done.data.available}
          lists={{
            to_send: toSend.data.handovers,
            sent: sent.data.handovers,
            done: done.data.handovers,
          }}
          businessId={business.id}
          canEdit={canEdit}
          messagesAvailable={toSend.data.messagesAvailable}
        />
      ) : (
        <ErrorState title={th("title")} description={th("loadFailed")} headingLevel={2} />
      )}
    </StudioChrome>
  );
}
