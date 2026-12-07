import type { MemberCompetition } from "@yourtal/contracts/competition/competition";

export type CompetitionPhase = "upcoming" | "open" | "closed" | "drawn" | "cancelled";

/** Where a competition is on the clock. `nowMs` comes from the server so a render is stable. */
export function competitionPhase(
  competition: Pick<MemberCompetition, "state" | "opensAt" | "closesAt">,
  nowMs: number,
): CompetitionPhase {
  if (competition.state === "drawn") return "drawn";
  if (competition.state === "cancelled") return "cancelled";
  if (nowMs < Date.parse(competition.opensAt)) return "upcoming";
  if (nowMs >= Date.parse(competition.closesAt)) return "closed";
  return "open";
}
