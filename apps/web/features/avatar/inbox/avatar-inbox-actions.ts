"use server";

import { z } from "zod";
import {
  avatarInboxForwardResultSchema,
  avatarInboxItemSchema,
  avatarInboxPageSchema,
} from "@yourtal/contracts/avatar/avatar-inbox";
import type {
  AvatarInboxForwardResult,
  AvatarInboxItem,
  AvatarInboxPage,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult } from "@/features/offers/offers-result";
import type { ActionResult } from "@/features/offers/offers-result";

const itemPath = (id: string, verb: string) =>
  `/api/me/avatar/inbox/${encodeURIComponent(id)}/${verb}`;

/** The next page after `cursor`. */
export async function loadMoreInboxAction(cursor: string): Promise<ActionResult<AvatarInboxPage>> {
  return toActionResult(
    await apiFetch(
      `/api/me/avatar/inbox?cursor=${encodeURIComponent(cursor)}`,
      avatarInboxPageSchema,
    ),
  );
}

/** Marks one item read. The API answers the updated item or nothing; `null` means "patch it here". */
export async function markInboxItemReadAction(
  id: string,
): Promise<ActionResult<AvatarInboxItem | null>> {
  const result = toActionResult(
    await apiFetch(itemPath(id, "read"), z.unknown(), { method: "POST" }),
  );
  if (!result.ok) return result;
  const item = avatarInboxItemSchema.safeParse(result.value);
  return { ok: true, value: item.success ? item.data : null };
}

/** Discards one item; it is no longer listed. The API answers the item or an empty body. */
export async function discardInboxItemAction(id: string): Promise<ActionResult<null>> {
  const result = toActionResult(
    await apiFetch(itemPath(id, "discard"), z.unknown(), { method: "POST" }),
  );
  return result.ok ? { ok: true, value: null } : result;
}

/** Forward: a demo item answers `forwarded: false` because nothing was posted or sent. */
export async function forwardInboxItemAction(
  id: string,
): Promise<ActionResult<AvatarInboxForwardResult>> {
  return toActionResult(
    await apiFetch(itemPath(id, "forward"), avatarInboxForwardResultSchema, { method: "POST" }),
  );
}
