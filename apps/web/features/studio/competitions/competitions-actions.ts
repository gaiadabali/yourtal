"use server";

import {
  businessCompetitionEntryListSchema,
  studioCompetitionSchema,
  type CreateCompetition,
  type StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import type { BusinessCompetitionEntry } from "@yourtal/contracts/competition/competition";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

const base = (businessId: string) => `/api/${businessId}/studio/competitions`;

export async function createCompetitionAction(
  businessId: string,
  body: CreateCompetition,
): Promise<ActionResult<StudioCompetition>> {
  return toActionResult(
    await apiFetch(base(businessId), studioCompetitionSchema, { method: "POST", body }),
  );
}

/** The entries as avatars: name and really issued handles, never the person. */
export async function listCompetitionEntriesAction(
  businessId: string,
  competitionId: string,
): Promise<ActionResult<readonly BusinessCompetitionEntry[]>> {
  const result = await apiFetch(
    `${base(businessId)}/${encodeURIComponent(competitionId)}/entries`,
    businessCompetitionEntryListSchema,
  );
  if (!result.ok) return toActionResult<readonly BusinessCompetitionEntry[]>(result);
  return { ok: true, value: result.data.entries };
}

/** Draw a closed competition: the seed is revealed and the prize goes to the winner's wallet. */
export async function drawCompetitionAction(
  businessId: string,
  competitionId: string,
): Promise<ActionResult<StudioCompetition>> {
  return toActionResult(
    await apiFetch(
      `${base(businessId)}/${encodeURIComponent(competitionId)}/draw`,
      studioCompetitionSchema,
      { method: "POST" },
    ),
  );
}
