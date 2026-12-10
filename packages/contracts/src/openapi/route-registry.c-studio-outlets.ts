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

const OUTLET_ID_PARAM: RoutePathParam = {
  name: "outletId",
  description: "One of this business's own outlets.",
  schema: { type: "string", format: "uuid" },
};

const OUTLETS_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`feature_off`: partner outlets are switched off (PARTNER_OUTLETS, off by default). " +
    "`region_not_supported`: outlets run in Australia only. " +
    "`name_taken`: this business already has an outlet with that name.",
  documented: true,
};

const OUTLET_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description:
    "No such outlet for this business (`outlet_not_found`); another business's outlet answers the same.",
  documented: true,
};

const BAD_DISTRICT: RouteErrorResponse = {
  status: 400,
  description:
    "`invalid_district`: the postcode is not in the area list. A rate above 10 000 basis points, a blank or long name or a wrong type is refused by validation.",
  documented: false,
};

/** WP2-T2: Studio's partner outlets. */
export const STUDIO_OUTLET_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/{tenantId}/studio/outlets",
    summary: "The business's partner outlets",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM],
    successStatus: 200,
    successDescription:
      "The business's own outlets, active or not. `available: false` and an empty list while partner outlets are off.",
    successSchema: ref("StudioOutletList"),
    errors: [OUTLETS_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/outlets",
    summary: "Add a partner outlet",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM],
    requestBody: { description: "The new outlet.", schema: ref("CreateStudioOutlet") },
    successStatus: 201,
    successDescription:
      "The outlet. When active it shows in members' outlet list straight away (partner outlets on).",
    successSchema: ref("StudioOutlet"),
    errors: [VALIDATION_400, BAD_DISTRICT, OUTLETS_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "patch",
    path: "/api/{tenantId}/studio/outlets/{outletId}",
    summary: "Change a partner outlet, or switch it on or off",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM, OUTLET_ID_PARAM],
    requestBody: { description: "Any of the outlet's fields.", schema: ref("UpdateStudioOutlet") },
    successStatus: 200,
    successDescription: "The outlet as it is now.",
    successSchema: ref("StudioOutlet"),
    errors: [
      VALIDATION_400,
      BAD_DISTRICT,
      OUTLET_NOT_FOUND,
      OUTLETS_REFUSED,
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
];
