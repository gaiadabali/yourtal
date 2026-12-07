"use server";

import { memberCompetitionSchema } from "@yourtal/contracts/competition/competition";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

/** One tap: `POST /api/competitions/:id/entries`. The body is empty; the avatar is the entry. */
export async function enterCompetitionAction(
  competitionId: string,
): Promise<ActionResult<MemberCompetition>> {
  return toActionResult(
    await apiFetch(
      `/api/competitions/${encodeURIComponent(competitionId)}/entries`,
      memberCompetitionSchema,
      { method: "POST" },
    ),
  );
}
