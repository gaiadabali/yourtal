import { COMPETITION_JURISDICTIONS } from "@yourtal/contracts/competition/competition";
import type { Region } from "@yourtal/contracts/region";

/**
 * The jurisdictions a business may choose: its region's own (AU states and territories, or ID)
 * and, when permits apply (`mode: "permitted"`), only those with a permit on file. Server pages
 * call this and pass the result down, so the client form never imports the Zod contract.
 */
export function offeredJurisdictions(
  region: Region,
  mode: "staging_simulation" | "permitted" | null,
  permitted: readonly string[],
): string[] {
  if (mode === null) return [];
  const own = COMPETITION_JURISDICTIONS.filter((code) => (region === "ID") === (code === "ID"));
  return mode === "permitted" ? own.filter((code) => permitted.includes(code)) : [...own];
}
