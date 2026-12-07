import Link from "next/link";
import { useTranslations } from "next-intl";
import type { MemberTender } from "@yourtal/contracts/tender/tender";
import { Button } from "@yourtal/ui/button";
import { EmptyState } from "@yourtal/ui/empty-state";
import { TenderCard } from "./tender-card";

/** The member's tenders, newest first, or the nudge to post the first one. */
export function TenderList({ tenders }: { tenders: readonly MemberTender[] }) {
  const t = useTranslations("tender");
  if (tenders.length === 0) {
    return (
      <EmptyState
        title={t("empty.title")}
        description={t("empty.body")}
        headingLevel={2}
        action={
          <Button asChild>
            <Link href="/tenders/new">{t("newCta")}</Link>
          </Button>
        }
      />
    );
  }
  return (
    <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
      {tenders.map((tender) => (
        <li key={tender.tenderId} className="flex flex-col">
          <TenderCard tender={tender} />
        </li>
      ))}
    </ul>
  );
}
