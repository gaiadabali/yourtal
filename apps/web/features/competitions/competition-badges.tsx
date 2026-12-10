import { useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { Badge } from "@yourtal/ui/badge";
import { Text } from "@yourtal/ui/text";
import { DemoBadge } from "@/features/shell/demo-badge";
import { competitionPhase, type CompetitionPhase } from "./competition-phase";

const PHASE_VARIANT: Record<CompetitionPhase, "success" | "secondary" | "outline"> = {
  open: "success",
  upcoming: "secondary",
  closed: "secondary",
  drawn: "secondary",
  cancelled: "outline",
};

/** The competition's phase, and what it means for this member (in, won, not this time). */
export function CompetitionBadges({
  competition,
  nowMs,
}: {
  competition: MemberCompetition;
  nowMs: number;
}) {
  const t = useTranslations("competitions.status");
  const god = useTranslations("competitions.godDraw");
  const phase = competitionPhase(competition, nowMs);
  return (
    <div className="flex flex-col items-start gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <Badge variant={PHASE_VARIANT[phase]}>{t(phase)}</Badge>
        {competition.promoter === "god" ? <Badge variant="outline">{god("label")}</Badge> : null}
        {competition.entered && competition.won === true ? (
          <Badge variant="reward">{t("won")}</Badge>
        ) : competition.entered && competition.won === false ? (
          <Badge variant="outline">{t("lost")}</Badge>
        ) : competition.entered ? (
          <Badge variant="default">{t("entered")}</Badge>
        ) : null}
      </div>
      {/* A draw run without a permit is a demo draw. */}
      {competition.mode === "staging_simulation" ? <DemoBadge caption="draw" /> : null}
      {/* GOD's draw (WP5-T3): nobody funds its prize yet, so members are told none is sent. */}
      {competition.promoter === "god" ? (
        <Text size="caption" tone="muted">
          {god("note")}
        </Text>
      ) : null}
    </div>
  );
}
