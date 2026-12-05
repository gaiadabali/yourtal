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

/** The reward basket (Studio) and the all-holdings wallet read, docs/16 X. */
const CAMPAIGN_ID_PARAM: RoutePathParam = {
  name: "campaignId",
  description: "The campaign whose basket this is, scoped to the tenant's own business.",
  schema: { type: "string", format: "uuid" },
};

const BASKET_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "No campaign with this id belongs to this business (`campaign_not_found`).",
  documented: true,
};

const BASKET_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`campaign_not_draft`: the basket is fixed once the campaign leaves draft. " +
    "`cash_sim_disabled`: this deployment does not run the cash simulation, so a cash pool is refused. " +
    "`cash_currency_mismatch`: cash must be in the campaign region's own currency.",
  documented: true,
};

const WALLET_UNAVAILABLE: RouteErrorResponse = {
  status: 502,
  description: "The ledger or voucher service refused or could not be reached.",
  documented: false,
};

export const REWARD_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/basket",
    summary: "A campaign's reward basket: cash pool and non-cash lines",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    successStatus: 200,
    successDescription: "The basket; an empty one (no cash, no lines) when none was set.",
    successSchema: ref("RewardBasket"),
    errors: [BASKET_NOT_FOUND, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "put",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/basket",
    summary: "Replace a draft campaign's reward basket",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    requestBody: {
      description: "The whole basket. Points stay on PUT .../reward; cash is simulated only.",
      schema: ref("SetRewardBasket"),
    },
    successStatus: 200,
    successDescription: "The basket as stored.",
    successSchema: ref("RewardBasket"),
    errors: [VALIDATION_400, BASKET_NOT_FOUND, BASKET_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/holdings",
    summary: "Everything the caller holds, grouped by kind",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "Points, simulated cash (null when the simulation is off), the first page of vouchers, " +
      "business loyalty points, freebies, prizes, competition entries and gifts.",
    successSchema: ref("WalletHoldings"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE, WALLET_UNAVAILABLE],
  },
];
