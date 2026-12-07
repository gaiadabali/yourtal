import { useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { Badge } from "@yourtal/ui/badge";
import { competitionPhase, type CompetitionPhase } from "./competition-phase";

const PHASE_VARIANT: Record<CompetitionPhase, "success" | "secondary" | "outline"> = {
  open: "success",
  upcoming: "secondary",
  closed: "secondary",
  drawn: "secondary",
  cancelled: "outline",
};

/** "Staging simulation: no real draw or permit", on every screen that shows such a competition. */
export function SimulationBadge() {
  const t = useTranslations("competitions");
  return <Badge variant="warning">{t("simulationBadge")}</Badge>;
}

/** The competition's phase, and what it means for this member (in, won, not this time). */
export function CompetitionBadges({
  competition,
  nowMs,
}: {
  competition: MemberCompetition;
  nowMs: number;
}) {
  const t = useTranslations("competitions.status");
  const phase = competitionPhase(competition, nowMs);
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Badge variant={PHASE_VARIANT[phase]}>{t(phase)}</Badge>
      {competition.entered && competition.won === true ? (
        <Badge variant="reward">{t("won")}</Badge>
      ) : competition.entered && competition.won === false ? (
        <Badge variant="outline">{t("lost")}</Badge>
      ) : competition.entered ? (
        <Badge variant="default">{t("entered")}</Badge>
      ) : null}
      {competition.mode === "staging_simulation" ? <SimulationBadge /> : null}
    </div>
  );
}
