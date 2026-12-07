import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { Text } from "@yourtal/ui/text";
import { formatWhen } from "@/features/offers/offers-format";
import { CompetitionBadges } from "./competition-badges";
import { competitionPhase } from "./competition-phase";

export interface CompetitionCardProps {
  competition: MemberCompetition;
  nowMs: number;
}

/** One competition in a list: the prize first, then who runs it and when it closes. */
export function CompetitionCard({ competition, nowMs }: CompetitionCardProps) {
  const t = useTranslations("competitions");
  const locale = useLocale();
  const phase = competitionPhase(competition, nowMs);
  const when =
    phase === "upcoming"
      ? t("opens", { date: formatWhen(competition.opensAt, locale, competition.region) })
      : t("closes", { date: formatWhen(competition.closesAt, locale, competition.region) });

  return (
    <Card variant="interactive" data-testid="competition-card">
      <CardHeader>
        <CardTitle as="h3">
          <Link
            href={`/competitions/${competition.competitionId}`}
            className="after:absolute after:inset-0 focus-visible:outline-none"
          >
            {competition.prizeTitle}
          </Link>
        </CardTitle>
        <Text size="body-sm" tone="muted">
          {competition.title} · {t("by", { business: competition.businessName })}
        </Text>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Text size="body-sm">{when}</Text>
        <CompetitionBadges competition={competition} nowMs={nowMs} />
      </CardContent>
    </Card>
  );
}
