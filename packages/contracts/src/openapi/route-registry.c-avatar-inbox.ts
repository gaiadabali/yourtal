import {
  FORBIDDEN,
  PDP_UNAVAILABLE,
  TENANT_ID_PARAM,
  VALIDATION_400,
  ref,
  type RouteDefinition,
  type RouteErrorResponse,
  type RoutePathParam,
} from "./route-registry-shared";

const ITEM_ID_PARAM: RoutePathParam = {
  name: "id",
  description: "An item in the caller's own avatar inbox.",
  schema: { type: "string", format: "uuid" },
};

const ITEM_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description:
    "`item_not_found`: no such item for the caller. Another member's item answers the same.",
  documented: true,
};

const INBOX_OFF: RouteErrorResponse = {
  status: 409,
  description: "`feature_off`: the avatar inbox is switched off (AVATAR_INBOX, off by default).",
  documented: true,
};

const STAFF_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`feature_off`: AVATAR_INBOX is off. `contacts_off`: avatar contacts are off, so there is no inbox to fill. " +
    "`contacts_not_demo`: the contacts are real, and demo items are never written for them.",
  documented: true,
};

const AVATAR_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "`avatar_not_found`: this member has no avatar.",
  documented: true,
};

/** WP4-T2, T4 and T6: the member's avatar inbox, the staff demo tool, and Studio's message to an avatar. */
export const AVATAR_INBOX_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/me/avatar/inbox",
    summary: "The texts and post that reached the member's avatar, newest first",
    tags: ["avatar"],
    pathParams: [],
    queryParams: [
      {
        name: "cursor",
        description: "The `nextCursor` of the previous page. Omit it for the first page.",
        required: false,
        schema: { type: "string", maxLength: 200 },
      },
    ],
    successStatus: 200,
    successDescription:
      "Up to 25 items of the caller's own inbox, discarded ones left out, and the unread count. " +
      "`available: false` and no items while the inbox is off.",
    successSchema: ref("AvatarInboxPage"),
    errors: [
      {
        status: 400,
        description: "`invalid_cursor`: the cursor was not one this inbox gave out.",
        documented: true,
      },
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "post",
    path: "/api/me/avatar/inbox/{id}/read",
    summary: "Mark an inbox item read",
    tags: ["avatar"],
    pathParams: [ITEM_ID_PARAM],
    successStatus: 200,
    successDescription: "The item. Reading it again changes nothing.",
    successSchema: ref("AvatarInboxItem"),
    errors: [ITEM_NOT_FOUND, INBOX_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/me/avatar/inbox/{id}/discard",
    summary: "Discard an inbox item; it no longer appears in the list",
    tags: ["avatar"],
    pathParams: [ITEM_ID_PARAM],
    successStatus: 204,
    successDescription: "Discarded. Discarding it again is the same.",
    successSchema: { type: "null" },
    errors: [ITEM_NOT_FOUND, INBOX_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/me/avatar/inbox/{id}/forward",
    summary: "Ask for a piece of post to be forwarded",
    tags: ["avatar"],
    pathParams: [ITEM_ID_PARAM],
    successStatus: 200,
    successDescription:
      "A demo item answers `forwarded: false` with `reason: demo_nothing_to_forward` and is unchanged. " +
      "A real item moves to `forward_requested`; asking again answers the same.",
    successSchema: ref("AvatarInboxForwardResult"),
    errors: [ITEM_NOT_FOUND, INBOX_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/staff/avatar-inbox/simulate",
    summary: "Write a demo text or piece of post into a member's avatar inbox",
    tags: ["staff"],
    pathParams: [],
    requestBody: {
      description: "The member (by id), the channel, the sender the member sees, and the text.",
      schema: ref("StaffAvatarInboxSimulate"),
    },
    successStatus: 200,
    successDescription:
      "The new item's id and time. Always demo; the member's number, box and email are never returned. Audited.",
    successSchema: ref("StaffAvatarInboxSimulated"),
    errors: [VALIDATION_400, AVATAR_NOT_FOUND, STAFF_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/avatar-messages",
    summary: "Message the avatar behind one of the business's entries, claims or prizes",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM],
    requestBody: {
      description:
        "The target (exactly one of `entryId`, `claimId`, `prizeHoldingId`), the channel (`email`, `text` or `post`), a subject and a body of 1,000 characters or fewer.",
      schema: ref("SendAvatarMessage"),
    },
    successStatus: 201,
    successDescription:
      "Recorded and delivered: `email` to the avatar's own Spambank address, `text` and `post` as an item in the avatar's inbox (`demo: true` while the contacts are demo). " +
      "No user id, address, number or box is ever returned. Needs the campaign edit capability, like marking a handover sent. " +
      "Limits: one message per target per day, 200 per business per day.",
    successSchema: ref("AvatarMessageSent"),
    errors: [
      VALIDATION_400,
      {
        status: 404,
        description:
          "`target_not_found`: no such entry, claim or prize for this business. Another business's target answers exactly the same.",
        documented: true,
      },
      {
        status: 409,
        description:
          "`feature_off`: AVATAR_MESSAGES (or AVATAR_INBOX) is off. " +
          "`avatar_unreachable`: the avatar has no active mailbox, phone number or P.O. Box for that channel; nothing is recorded. " +
          "`message_already_sent_today`: this target was already messaged today (UTC).",
        documented: true,
      },
      {
        status: 429,
        description:
          "`business_daily_limit`: the business has sent 200 messages to avatars today (UTC).",
        documented: true,
      },
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
];
