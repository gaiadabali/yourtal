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

const HOLDING_ID_PARAM = (description: string): RoutePathParam => ({
  name: "holdingId",
  description,
  schema: { type: "string", format: "uuid" },
});

const COUNTER_UNAUTHORIZED: RouteErrorResponse = {
  status: 401,
  description: "No device credential presented, or it is unknown or revoked.",
  documented: true,
};

const HOLDING_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description:
    "No such item for the caller (`holding_not_found`), or no claim on it (`claim_not_found`).",
  documented: true,
};

const HANDOVER_OFF: RouteErrorResponse = {
  status: 409,
  description:
    "`feature_off`: handovers are switched off (REWARD_HANDOVERS, off by default). " +
    "`holding_not_open`: the item is used, expired, or not a freebie, gift or prize. " +
    "`method_not_allowed`: the business did not allow this way. " +
    "`already_claimed`: a post or email claim already holds the item.",
  documented: true,
};

const CLAIM_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`feature_off`, `holding_not_open`, `method_not_allowed`, `already_claimed` as for a pickup code. " +
    "`avatar_email_needed`: the avatar has no email yet. " +
    "`avatar_po_box_needed`: the avatar has no P.O. Box yet.",
  documented: true,
};

const RECEIVED_REFUSED: RouteErrorResponse = {
  status: 409,
  description: "`feature_off`, or `claim_not_sent`: the business has not marked it sent yet.",
  documented: true,
};

const PICKUP_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description:
    "`pickup_not_found`: no such code at this business, including a code that belongs to another business.",
  documented: true,
};

const PICKUP_EXPIRED: RouteErrorResponse = {
  status: 410,
  description: "`pickup_expired`: the code is past its 15 minutes.",
  documented: true,
};

const PICKUP_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`feature_off`, or `pickup_not_open`: the code was replaced, or the item is no longer ready.",
  documented: true,
};

const HANDOVER_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description:
    "No such claim for this business (`handover_not_found`); another business's item answers the same.",
  documented: true,
};

const SENT_REFUSED: RouteErrorResponse = {
  status: 409,
  description: "`claim_not_open`: the claim is already received or was cancelled.",
  documented: true,
};

/** WP3-T4 to T6: counter pickup codes, post and email claims, and Studio's handover queue. */
export const HANDOVER_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "post",
    path: "/api/wallet/holdings/{holdingId}/pickup",
    summary: "Make a 15-minute code to use a freebie, gift or prize at the counter",
    tags: ["wallet"],
    pathParams: [HOLDING_ID_PARAM("The caller's own freebie, instant gift or prize.")],
    successStatus: 201,
    successDescription:
      "The code, shown once; only its hash is kept. Asking again cancels the open code first.",
    successSchema: ref("HoldingPickupCode"),
    errors: [HOLDING_NOT_FOUND, HANDOVER_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/holdings/{holdingId}/claim",
    summary: "Claim a freebie, gift or prize by post or email",
    tags: ["wallet"],
    pathParams: [HOLDING_ID_PARAM("The caller's own freebie, instant gift or prize.")],
    requestBody: { description: "How the business should send it.", schema: ref("ClaimHolding") },
    successStatus: 201,
    successDescription:
      "The claim. The business is shown the avatar only; `demoAddress` is true when the P.O. Box is a demo one.",
    successSchema: ref("HoldingClaimView"),
    errors: [VALIDATION_400, HOLDING_NOT_FOUND, CLAIM_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/holdings/{holdingId}/received",
    summary: "Confirm that a claimed item arrived",
    tags: ["wallet"],
    pathParams: [HOLDING_ID_PARAM("The caller's own claimed item.")],
    successStatus: 200,
    successDescription: "The claim, received. Only a claim marked sent can be confirmed.",
    successSchema: ref("HoldingClaimView"),
    errors: [HOLDING_NOT_FOUND, RECEIVED_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/counter/pickups/lookup",
    summary: "Preview a member's pickup code (nothing changes)",
    tags: ["counter"],
    pathParams: [],
    requestBody: { description: "The code the member shows.", schema: ref("CounterPickup") },
    successStatus: 200,
    successDescription: "The item and the avatar's name; nothing else about the member.",
    successSchema: ref("CounterPickupResult"),
    errors: [
      VALIDATION_400,
      COUNTER_UNAUTHORIZED,
      PICKUP_NOT_FOUND,
      PICKUP_EXPIRED,
      PICKUP_REFUSED,
      FORBIDDEN,
    ],
  },
  {
    method: "post",
    path: "/api/counter/pickups/capture",
    summary: "Capture a pickup code: the item is used (a prize received)",
    tags: ["counter"],
    pathParams: [],
    requestBody: { description: "The code the member shows.", schema: ref("CounterPickup") },
    successStatus: 200,
    successDescription: "The captured pickup; a replay answers the same and never captures twice.",
    successSchema: ref("CounterPickupResult"),
    errors: [
      VALIDATION_400,
      COUNTER_UNAUTHORIZED,
      PICKUP_NOT_FOUND,
      PICKUP_EXPIRED,
      PICKUP_REFUSED,
      FORBIDDEN,
    ],
  },
  {
    method: "get",
    path: "/api/{tenantId}/studio/handovers",
    summary: "The business's post and email claims, by tab",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM],
    queryParams: [
      {
        name: "tab",
        description: "`to_send` (default), `sent` or `done`.",
        required: false,
        schema: { type: "string", enum: ["to_send", "sent", "done"] },
      },
    ],
    successStatus: 200,
    successDescription:
      "Up to 200 claims on this business's own items, competition prizes included. Members appear by avatar only. `available: false` while handovers are off.",
    successSchema: ref("StudioHandoverList"),
    errors: [VALIDATION_400, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/handovers/{holdingId}/sent",
    summary: "Mark a claim as sent",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM, HOLDING_ID_PARAM("The claimed item.")],
    successStatus: 200,
    successDescription: "The claim, sent. Marking a sent claim again answers the same row.",
    successSchema: ref("StudioHandover"),
    errors: [HANDOVER_NOT_FOUND, SENT_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
];
