import "server-only";

import { cache } from "react";
import { avatarSchema } from "@yourtal/contracts/avatar/avatar";
import type { Avatar } from "@yourtal/contracts/avatar/avatar";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";

/** `GET /api/avatar/me`: the member's avatar. The first read makes it for an older account. */
export const getAvatar = cache((): Promise<ApiResult<Avatar>> =>
  apiFetch("/api/avatar/me", avatarSchema),
);
