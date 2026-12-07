import "server-only";

import {
  memberCompetitionListSchema,
  memberCompetitionSchema,
  type MemberCompetition,
  type MemberCompetitionList,
} from "@yourtal/contracts/competition/competition";
import {
  competitionEntryFormSchema,
  type CompetitionEntryForm,
} from "@yourtal/contracts/competition/competition-entry";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/competitions`: open ones first, then those closed in the last 30 days. */
export function listCompetitions(): Promise<ApiResult<MemberCompetitionList>> {
  return apiFetch("/api/competitions", memberCompetitionListSchema);
}

/** `GET /api/competitions/mine`: the caller's own entries, newest first. */
export function listMyCompetitions(): Promise<ApiResult<MemberCompetitionList>> {
  return apiFetch("/api/competitions/mine", memberCompetitionListSchema);
}

export function getCompetition(id: string): Promise<ApiResult<MemberCompetition>> {
  return apiFetch(`/api/competitions/${encodeURIComponent(id)}`, memberCompetitionSchema);
}

/** The entry form, filled from the avatar: nothing in it is typed by the member. */
export function getEntryForm(id: string): Promise<ApiResult<CompetitionEntryForm>> {
  return apiFetch(
    `/api/competitions/${encodeURIComponent(id)}/entry-form`,
    competitionEntryFormSchema,
  );
}
