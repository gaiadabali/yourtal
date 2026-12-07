"use server";

import { avatarSchema } from "@yourtal/contracts/avatar/avatar";
import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";

/** Another generated name. A 429 carries `resetsAt` in its details. */
export async function regenerateAvatarNameAction(): Promise<ApiResult<Avatar>> {
  return apiFetch("/api/avatar/me/name", avatarSchema, { method: "POST" });
}
