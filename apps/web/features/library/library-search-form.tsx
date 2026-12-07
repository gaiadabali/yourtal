import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";

/**
 * A plain GET form: the search lives in the URL (`?q=`), so it works before any script loads, the
 * back button does the right thing, and the page stays a server component.
 */
export function LibrarySearchForm({ query, tooShort }: { query: string; tooShort?: boolean }) {
  const t = useTranslations("library");
  return (
    <form
      method="get"
      action="/store/library"
      role="search"
      className="flex flex-col gap-3 sm:flex-row sm:items-end"
    >
      <Input
        name="q"
        type="search"
        label={t("searchLabel")}
        placeholder={t("searchPlaceholder")}
        defaultValue={query}
        maxLength={120}
        autoComplete="off"
        wrapperClassName="flex-1"
        {...(tooShort ? { errorMessage: t("tooShort") } : {})}
      />
      <Button type="submit" className="sm:mb-0">
        {t("searchCta")}
      </Button>
    </form>
  );
}
