"use server";

import {
  avatarMessageSentSchema,
  type AvatarMessageSent,
  type SendAvatarMessage,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { apiFetch } from "@/lib/api/api-fetch";
import { toActionResult, type ActionResult } from "@/features/offers/offers-result";

/**
 * Messages the avatar behind an entry, a claim or a prize. The answer says it was sent, never where:
 * the business is not told an address, number or box.
 */
export async function sendAvatarMessageAction(
  businessId: string,
  body: SendAvatarMessage,
): Promise<ActionResult<AvatarMessageSent>> {
  return toActionResult(
    await apiFetch(`/api/${businessId}/studio/avatar-messages`, avatarMessageSentSchema, {
      method: "POST",
      body,
    }),
  );
}
