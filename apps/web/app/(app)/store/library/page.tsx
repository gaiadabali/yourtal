import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PageContainer } from "@yourtal/ui/page-container";
import { PageHeader } from "@yourtal/ui/page-header";
import { getMeProfile, getViewerArea } from "@/features/me/me-data";
import { searchLibrary } from "@/features/library/library-data";
import { LibraryResults } from "@/features/library/library-results";
import { LibrarySearchForm } from "@/features/library/library-search-form";

const MIN_QUERY = 2;

function first(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? "";
}

/**
 * `/store/library`: "What are you about to buy?" The query is in the URL (`?q=`), the search runs
 * on the server, and the member's own area (if they set one) ranks nearby coupons higher.
 */
export default async function LibraryPage(props: PageProps<"/store/library">) {
  const t = await getTranslations("library");
  const searchParams = await props.searchParams;
  const query = first(searchParams["q"]);
  const searching = query.length >= MIN_QUERY;

  let district = first(searchParams["district"]) || undefined;
  if (searching && district === undefined) {
    // The API refuses the area read for a teen, so ask only for an adult.
    const me = await getMeProfile();
    if (me.ok && me.data.profile.ageBand === "adult") {
      const area = await getViewerArea();
      district = area.ok ? area.data.area?.names[0] : undefined;
    }
  }
  const result = searching ? await searchLibrary(query, district) : null;

  return (
    <PageContainer width="default" className="flex flex-col gap-6 py-6">
      <PageHeader title={t("title")} description={t("intro")} />
      <LibrarySearchForm query={query} tooShort={query.length > 0 && !searching} />
      {result !== null && !result.ok ? (
        <ErrorState title={t("failed.title")} description={t("failed.body")} headingLevel={2} />
      ) : (
        <LibraryResults result={result?.ok ? result.data : null} query={query} />
      )}
    </PageContainer>
  );
}
