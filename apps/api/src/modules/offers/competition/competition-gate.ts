import type {
  CompetitionJurisdiction,
  CompetitionMode,
} from "@yourtal/contracts/competition/competition";
import { mayRunPrizeDraw } from "@yourtal/jurisdiction/policy-query";

/**
 * Which mode a business's competition may run in, or null when it may not run at all.
 *
 * `prizeDrawsEnabled` (packages/jurisdiction) stays false in AU and ID: neither has a standing
 * permit. A business with a permit an admin recorded for that jurisdiction runs it `permitted`,
 * in any environment. Without one it runs only as the named staging simulation, which boot
 * refuses on APP_ENV=production, so production keeps competitions off until a permit is set.
 */
export function competitionModeFor(input: {
  readonly region: "AU" | "ID";
  readonly jurisdiction: CompetitionJurisdiction;
  readonly permitted: readonly CompetitionJurisdiction[];
  readonly stagingEnabled: boolean;
}): CompetitionMode | null {
  if (!jurisdictionInRegion(input.region, input.jurisdiction)) return null;
  if (mayRunPrizeDraw(input.region).allowed || input.permitted.includes(input.jurisdiction)) {
    return "permitted";
  }
  return input.stagingEnabled ? "staging_simulation" : null;
}

export const jurisdictionInRegion = (
  region: "AU" | "ID",
  jurisdiction: CompetitionJurisdiction,
): boolean => (region === "ID") === (jurisdiction === "ID");

/** A competition already made may still draw only while its own footing holds. */
export function mayDraw(input: {
  readonly mode: CompetitionMode;
  readonly region: "AU" | "ID";
  readonly jurisdiction: CompetitionJurisdiction;
  readonly permitted: readonly CompetitionJurisdiction[];
  readonly stagingEnabled: boolean;
}): boolean {
  if (input.mode === "staging_simulation") return input.stagingEnabled;
  return competitionModeFor({ ...input, stagingEnabled: false }) === "permitted";
}
