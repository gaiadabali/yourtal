import { avatarRegenerationLimitSchema, avatarSchema } from "../avatar/avatar";
import { FORBIDDEN, inlineSchema, type RouteDefinition } from "./route-registry-shared";

/** The signed-in member's avatar: read it, or ask for another generated name. */
export const AVATAR_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/avatar/me",
    summary: "The member's avatar: its name, and its email, phone and P.O. Box slots",
    tags: ["avatar"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "Made on the first read if registration did not make it. Each contact is issued, not yet " +
      "issued (a slot waiting for a provider or a mailbox), or not allowed (an account under 18).",
    successSchema: inlineSchema(avatarSchema),
    errors: [FORBIDDEN],
  },
  {
    method: "post",
    path: "/api/avatar/me/name",
    summary: "Another generated name for the avatar; the member cannot choose one",
    tags: ["avatar"],
    pathParams: [],
    successStatus: 200,
    successDescription: "The avatar with its new name. The old name is retired for ever.",
    successSchema: inlineSchema(avatarSchema),
    errors: [
      FORBIDDEN,
      {
        status: 429,
        description:
          "Three names a day are used (avatar_regeneration_limit); resetsAt says when the next is allowed.",
        documented: true,
        schema: inlineSchema(avatarRegenerationLimitSchema),
      },
    ],
  },
];
