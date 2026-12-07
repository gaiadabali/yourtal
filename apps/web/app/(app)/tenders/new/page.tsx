import { getTranslations } from "next-intl/server";
import {
  TENDER_CATEGORIES,
  TENDER_DEFAULT_OPEN_DAYS,
  TENDER_MAX_OPEN_DAYS,
} from "@yourtal/contracts/tender/tender";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import { getMeProfile, getViewerArea } from "@/features/me/me-data";
import { getRegion } from "@/features/region/get-region";
import { regionDisplayConfig } from "@/features/region/region-config";
import { TenderPostForm } from "@/features/tender/tender-post-form";
import { EmptyState } from "@yourtal/ui/empty-state";

/** `/tenders/new`: post a purchase for offers. The currency is the member's region's own. */
export default async function NewTenderPage() {
  const t = await getTranslations("tender");
  const [region, me] = await Promise.all([getRegion(), getMeProfile()]);
  // The API refuses a teen outright; this only spares them a form that would never work.
  if (me.ok && me.data.profile.ageBand === "teen") {
    return (
      <PageContainer width="narrow" className="py-6">
        <EmptyState
          title={t("unavailable.title")}
          description={t("unavailable.body")}
          headingLevel={2}
        />
      </PageContainer>
    );
  }
  const area = me.ok ? await getViewerArea() : null;
  const district = area?.ok ? area.data.area?.names[0] : undefined;

  return (
    <PageContainer width="narrow" className="flex flex-col gap-6 py-6">
      <PageHeader title={t("newTitle")} description={t("newIntro")} />
      <TenderPostForm
        currency={regionDisplayConfig(region).currency}
        categories={TENDER_CATEGORIES}
        defaultDays={TENDER_DEFAULT_OPEN_DAYS}
        maxDays={TENDER_MAX_OPEN_DAYS}
        {...(district === undefined ? {} : { defaultDistrict: district })}
      />
    </PageContainer>
  );
}
