import { getTranslations } from "next-intl/server";
import { EmptyState } from "@yourtal/ui/empty-state";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import { CompetitionList } from "@/features/competitions/competition-list";
import { listCompetitions, listMyCompetitions } from "@/features/competitions/competition-data";
import { loadState } from "@/features/offers/offers-result";

/** `/competitions`: what is open, the caller's own entries, and what closed recently. Adults only. */
export default async function CompetitionsPage() {
  const t = await getTranslations("competitions");
  const [all, mine] = await Promise.all([listCompetitions(), listMyCompetitions()]);
  const state = loadState(all);

  return (
    <PageContainer width="default" className="flex flex-col gap-6 py-6">
      <PageHeader title={t("title")} description={t("intro")} />
      {state === "unavailable" ? (
        <EmptyState
          title={t("unavailable.title")}
          description={t("unavailable.body")}
          headingLevel={2}
        />
      ) : !all.ok ? (
        <ErrorState
          title={t("loadFailed.title")}
          description={t("loadFailed.body")}
          headingLevel={2}
        />
      ) : (
        <CompetitionList
          competitions={all.data.competitions}
          mine={mine.ok ? mine.data.competitions : []}
          nowMs={Date.now()}
        />
      )}
    </PageContainer>
  );
}
