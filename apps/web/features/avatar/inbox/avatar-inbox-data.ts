import "server-only";

import { cache } from "react";
import { avatarInboxPageSchema } from "@yourtal/contracts/avatar/avatar-inbox";
import type { AvatarInboxPage } from "@yourtal/contracts/avatar/avatar-inbox";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";

/**
 * `GET /api/me/avatar/inbox`: one page of the avatar's texts and post, newest first. `available`
 * is false while the feature is off, so /me and the inbox page both ask the API, never the env.
 */
export const getAvatarInbox = cache((cursor?: string): Promise<ApiResult<AvatarInboxPage>> =>
  apiFetch(
    `/api/me/avatar/inbox${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
    avatarInboxPageSchema,
  ),
);
