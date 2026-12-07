import { useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Heading } from "@yourtal/ui/heading";
import { CompetitionCard } from "./competition-card";
import { competitionPhase } from "./competition-phase";

export interface CompetitionListProps {
  competitions: readonly MemberCompetition[];
  /** The caller's own entries (`GET /api/competitions/mine`). */
  mine: readonly MemberCompetition[];
  nowMs: number;
}

function Group({
  id,
  title,
  items,
  nowMs,
  empty,
}: {
  id: string;
  title: string;
  items: readonly MemberCompetition[];
  nowMs: number;
  empty?: { title: string; body: string };
}) {
  if (items.length === 0 && !empty) return null;
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <Heading id={id} level={2} size="title">
        {title}
      </Heading>
      {items.length === 0 && empty ? (
        <EmptyState title={empty.title} description={empty.body} headingLevel={3} />
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {items.map((c) => (
            <li key={c.competitionId} className="flex flex-col">
              <CompetitionCard competition={c} nowMs={nowMs} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** Open now, then the caller's own entries, then what closed recently. */
export function CompetitionList({ competitions, mine, nowMs }: CompetitionListProps) {
  const t = useTranslations("competitions");
  const open = competitions.filter((c) => {
    const phase = competitionPhase(c, nowMs);
    return phase === "open" || phase === "upcoming";
  });
  const closed = competitions.filter((c) => !open.includes(c));
  return (
    <div className="flex flex-col gap-8">
      <Group
        id="competitions-open"
        title={t("sections.open")}
        items={open}
        nowMs={nowMs}
        empty={{ title: t("empty.openTitle"), body: t("empty.openBody") }}
      />
      <Group
        id="competitions-mine"
        title={t("sections.mine")}
        items={mine}
        nowMs={nowMs}
        empty={{ title: t("empty.mineTitle"), body: t("empty.mineBody") }}
      />
      <Group id="competitions-closed" title={t("sections.closed")} items={closed} nowMs={nowMs} />
    </div>
  );
}
