"use server";

import { memberGodDrawSchema, type MemberGodDraw } from "@yourtal/contracts/competition/god-draw";
import { apiFetch } from "@/lib/api/api-fetch";

/**
 * WP5-T3: where the signed-in member stands with GOD's draw, read after a completion (the API
 * enters them before it answers the completion). Null on any failure: the note just stays away.
 */
export async function godDrawStatusAction(): Promise<MemberGodDraw | null> {
  const result = await apiFetch("/api/competitions/god-draw", memberGodDrawSchema);
  return result.ok ? result.data : null;
}
