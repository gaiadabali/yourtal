"use server";

import * as z from "zod";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";
import { myProfileSchema } from "@yourtal/contracts/profile/api";
import type { ConsentedSource, MyProfile } from "@yourtal/contracts/profile/api";
import type { OccupationCode } from "@yourtal/contracts/profile/levels";

/**
 * Mutations for the levelled profile on Me. The PUT answers are not read (their shape is the
 * API's to change); each one is followed by a fresh `GET /api/me/profile`, so the section always
 * shows what the server holds, including a source's data gone after it was turned off.
 */

export async function setOccupationAction(
  occupation: OccupationCode | null,
): Promise<ApiResult<MyProfile>> {
  const put = await apiFetch("/api/me/profile/occupation", z.unknown(), {
    method: "PUT",
    body: { occupation },
  });
  if (!put.ok) return put;
  return apiFetch("/api/me/profile", myProfileSchema);
}

export async function setSourceAction(
  source: ConsentedSource,
  enabled: boolean,
): Promise<ApiResult<MyProfile>> {
  const put = await apiFetch(`/api/me/profile/sources/${source}`, z.unknown(), {
    method: "PUT",
    body: { enabled },
  });
  if (!put.ok) return put;
  return apiFetch("/api/me/profile", myProfileSchema);
}
