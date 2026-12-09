import type { StaffCompetition } from "@yourtal/contracts/competition/god-draw";

/** What a competition's state reads as: an open one past its close is waiting for its draw. */
export function competitionStateKey(
  competition: Pick<StaffCompetition, "state" | "closesAt">,
  now: number,
): "open" | "closedUndrawn" | "drawn" | "cancelled" {
  if (competition.state === "open" && Date.parse(competition.closesAt) <= now) {
    return "closedUndrawn";
  }
  return competition.state;
}

/** GOD's draw can be drawn once it has closed and has not been drawn. */
export function canDrawGodDraw(
  competition: Pick<StaffCompetition, "promoter" | "state" | "closesAt">,
  now: number,
): boolean {
  return (
    competition.promoter === "god" && competitionStateKey(competition, now) === "closedUndrawn"
  );
}
