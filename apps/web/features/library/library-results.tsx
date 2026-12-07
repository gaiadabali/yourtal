import { useTranslations } from "next-intl";
import type { LibrarySearchResult } from "@yourtal/contracts/library/library-search";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Heading } from "@yourtal/ui/heading";
import { LibraryCard } from "./library-card";

export interface LibraryResultsProps {
  /** `null` before the member has typed anything. */
  result: LibrarySearchResult | null;
  query: string;
}

/** Ranked coupon cards, or the empty state for no query / no matches. */
export function LibraryResults({ result, query }: LibraryResultsProps) {
  const t = useTranslations("library");
  if (result === null) {
    return (
      <EmptyState
        title={t("emptyNoQuery.title")}
        description={t("emptyNoQuery.body")}
        headingLevel={2}
      />
    );
  }
  if (result.matches.length === 0) {
    return (
      <EmptyState
        title={t("emptyNoMatch.title", { query })}
        description={t("emptyNoMatch.body")}
        headingLevel={2}
      />
    );
  }
  return (
    <section aria-labelledby="library-results" className="flex flex-col gap-3">
      <Heading id="library-results" level={2} size="title">
        {t("resultsHeading", { count: result.matches.length, query })}
      </Heading>
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {result.matches.map((match) => (
          <li key={match.listingId} className="flex flex-col">
            <LibraryCard match={match} />
          </li>
        ))}
      </ul>
    </section>
  );
}
