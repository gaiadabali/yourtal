import { getTranslations } from "next-intl/server";
import { EmptyState } from "@yourtal/ui/empty-state";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { loadState } from "@/features/offers/offers-result";
import { getTender } from "@/features/tender/tender-data";
import { TenderDetail } from "@/features/tender/tender-detail";

/** `/tenders/[tenderId]`: one tender, its offers lowest price first, and accepting one. */
export default async function TenderPage(props: PageProps<"/tenders/[tenderId]">) {
  const { tenderId } = await props.params;
  const t = await getTranslations("tender");
  const result = await getTender(tenderId);
  const state = loadState(result);

  return (
    <PageContainer width="narrow" className="py-6">
      {result.ok ? (
        <TenderDetail tender={result.data} />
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
