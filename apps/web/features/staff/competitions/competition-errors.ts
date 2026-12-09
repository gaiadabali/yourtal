import type { ApiError } from "@/lib/api/api-fetch";

/** The API's competition refusals the staff screen words itself (messages under `staff.competitions.errors`). */
const WORDED = [
  "competition_not_found",
  "competitions_not_permitted",
  "competition_not_closed",
  "competition_already_drawn",
  "competition_jurisdiction_region",
  "god_draw_off",
  "god_draw_already_open",
] as const;

export type StaffCompetitionErrorKey = (typeof WORDED)[number] | "forbidden" | "failed";

/** An API error to the message key a staff member reads; anything unexpected is the generic one. */
export function staffCompetitionErrorKey(error: ApiError): StaffCompetitionErrorKey {
  if (error.kind !== "http") return "failed";
  const code = (WORDED as readonly string[]).find((known) => known === error.code);
  if (code !== undefined) return code as StaffCompetitionErrorKey;
  return error.status === 403 ? "forbidden" : "failed";
}
