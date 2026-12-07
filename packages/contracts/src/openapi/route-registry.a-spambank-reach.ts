import {
  memberReachOverviewSchema,
  memberSendersSchema,
  setReachPriceRequestSchema,
  staffBlockDecisionSchema,
  staffSenderBlocksSchema,
  voteResultSchema,
} from "../spambank/reach";
import {
  FORBIDDEN,
  PDP_UNAVAILABLE,
  VALIDATION_400,
  inlineSchema,
  type RouteDefinition,
  type RouteErrorResponse,
  type RoutePathParam,
} from "./route-registry-shared";

/**
 * SpamBank pay-to-reach and group blocking (theme 8), `apps/api/src/modules/spambank/reach/`. The sender's
 * own routes (`/api/spambank/reach/{domain}/{sig}`) are mounted on the raw Fastify instance like the
 * opt-out and are not part of this contract. Payments are SIMULATED.
 */

const DOMAIN: RoutePathParam = {
  name: "domain",
  description: "A sender's registrable domain (lower case), one that has mailed this member.",
  schema: { type: "string", maxLength: 253 },
};

const NOT_ENABLED: RouteErrorResponse = {
  status: 409,
  description: "The member has no active mailbox (not_enabled).",
  documented: true,
};
const OFF: RouteErrorResponse = {
  status: 404,
  description: "Pay-to-reach is switched off (not_found).",
  documented: true,
};
const VOTE_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "not_a_sender_of_yours (the sender never mailed this member), already_blocked, or not_enabled.",
  documented: true,
};
const VOTE_LIMIT: RouteErrorResponse = {
  status: 429,
  description: "daily_vote_limit: the member's votes for the last 24 hours are used.",
  documented: true,
};

export const SPAMBANK_REACH_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/spambank/me/reach",
    summary: "The member's price to open, earnings (simulated) and recent invoices",
    tags: ["spambank"],
    pathParams: [],
    successStatus: 200,
    successDescription: "enabled is false when pay-to-reach is off; the rest still reads.",
    successSchema: inlineSchema(memberReachOverviewSchema),
    errors: [FORBIDDEN, NOT_ENABLED],
  },
  {
    method: "put",
    path: "/api/spambank/me/reach/price",
    summary: "Set the member's price to open a message from an unknown commercial sender",
    tags: ["spambank"],
    pathParams: [],
    requestBody: {
      description: "Minor units of the region's currency, within the region's bounds.",
      schema: inlineSchema(setReachPriceRequestSchema),
    },
    successStatus: 200,
    successDescription: "The overview with the new price.",
    successSchema: inlineSchema(memberReachOverviewSchema),
    errors: [VALIDATION_400, FORBIDDEN, OFF, NOT_ENABLED],
  },
  {
    method: "get",
    path: "/api/spambank/me/reach/senders",
    summary: "Senders that mailed the member, with the group's block state",
    tags: ["spambank"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Counts below the privacy floor are null.",
    successSchema: inlineSchema(memberSendersSchema),
    errors: [FORBIDDEN, NOT_ENABLED],
  },
  {
    method: "put",
    path: "/api/spambank/me/reach/senders/{domain}/vote",
    summary: "Vote to shut a sender out (one vote per member per sender)",
    tags: ["spambank"],
    pathParams: [DOMAIN],
    successStatus: 200,
    successDescription: "The vote and the sender's state now.",
    successSchema: inlineSchema(voteResultSchema),
    errors: [VALIDATION_400, FORBIDDEN, OFF, VOTE_REFUSED, VOTE_LIMIT],
  },
  {
    method: "delete",
    path: "/api/spambank/me/reach/senders/{domain}/vote",
    summary: "Withdraw the member's vote (a block in force stays until staff lift it)",
    tags: ["spambank"],
    pathParams: [DOMAIN],
    successStatus: 200,
    successDescription: "The sender's state now.",
    successSchema: inlineSchema(voteResultSchema),
    errors: [VALIDATION_400, FORBIDDEN, OFF, NOT_ENABLED],
  },
  {
    method: "get",
    path: "/api/staff/spambank/blocks",
    summary: "Senders members shut out in the caller's region, with appeals",
    tags: ["staff", "spambank"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Appeals first. No member identity. ops and support.",
    successSchema: inlineSchema(staffSenderBlocksSchema),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/staff/spambank/blocks/{domain}/decision",
    summary: "Lift or uphold a group block",
    tags: ["staff", "spambank"],
    pathParams: [DOMAIN],
    requestBody: {
      description: "lift (the votes are cleared) or uphold, and the reason, which is audited.",
      schema: inlineSchema(staffBlockDecisionSchema),
    },
    successStatus: 204,
    successDescription: "Decided. ops only.",
    successSchema: { type: "null" },
    errors: [
      VALIDATION_400,
      FORBIDDEN,
      {
        status: 404,
        description: "No block on that sender in the caller's region.",
        documented: true,
      },
      PDP_UNAVAILABLE,
    ],
  },
];
