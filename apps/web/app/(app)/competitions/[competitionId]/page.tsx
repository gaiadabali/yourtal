import { getTranslations } from "next-intl/server";
import { EmptyState } from "@yourtal/ui/empty-state";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { CompetitionDetail } from "@/features/competitions/competition-detail";
import { getCompetition, getEntryForm } from "@/features/competitions/competition-data";
import { loadState } from "@/features/offers/offers-result";

/** `/competitions/[competitionId]`: the prize, the one-tap entry, the fairness check and the result. */
export default async function CompetitionPage(props: PageProps<"/competitions/[competitionId]">) {
  const { competitionId } = await props.params;
  const t = await getTranslations("competitions");
  const [competition, form] = await Promise.all([
    getCompetition(competitionId),
    getEntryForm(competitionId),
  ]);
  const state = loadState(competition);

  return (
    <PageContainer width="narrow" className="py-6">
      {competition.ok ? (
        <CompetitionDetail
          competition={competition.data}
          entryForm={form.ok ? form.data : null}
          nowMs={Date.now()}
        />
      ) : state === "unavailable" ? (
        <EmptyState
          title={t("unavailable.title")}
          description={t("unavailable.body")}
          headingLevel={2}
        />
      ) : state === "notFound" ? (
        <EmptyState title={t("notFound.title")} description={t("notFound.body")} headingLevel={2} />
      ) : (
        <ErrorState
          title={t("loadFailed.title")}
          description={t("loadFailed.body")}
          headingLevel={2}
        />
      )}
    </PageContainer>
  );
}
