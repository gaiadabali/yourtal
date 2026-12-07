import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { Button } from "@yourtal/ui/button";
import { EmptyState } from "@yourtal/ui/empty-state";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import { loadState } from "@/features/offers/offers-result";
import { listTenders } from "@/features/tender/tender-data";
import { TenderList } from "@/features/tender/tender-list";

/** `/tenders`: the caller's tenders and how many offers each has. Adults only. */
export default async function TendersPage() {
  const t = await getTranslations("tender");
  const result = await listTenders();
  const state = loadState(result);

  return (
    <PageContainer width="default" className="flex flex-col gap-6 py-6">
      <PageHeader
        title={t("title")}
        description={t("intro")}
        actions={
          state === "ok" ? (
            <Button asChild>
              <Link href="/tenders/new">{t("newCta")}</Link>
            </Button>
          ) : null
        }
      />
      {result.ok ? (
        <TenderList tenders={result.data.tenders} />
      ) : state === "unavailable" ? (
        <EmptyState
          title={t("unavailable.title")}
          description={t("unavailable.body")}
          headingLevel={2}
        />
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
