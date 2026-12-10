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

const SETTLEMENT_ID_PARAM: RoutePathParam = {
  name: "settlementId",
  description: "The settlement.",
  schema: { type: "string", format: "uuid" },
};

const SETTLEMENT_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "`settlement_not_found`: no such settlement.",
  documented: true,
};

const SETTLEMENT_OFF: RouteErrorResponse = {
  status: 409,
  description: "`feature_off`: partner outlets are switched off (PARTNER_OUTLETS, off by default).",
  documented: true,
};

/** WP2-T5: what partner outlets are paid for what members spent (demo money, payout driver). */
export const OUTLET_SETTLEMENT_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/{tenantId}/studio/outlet-settlements",
    summary: "A business's own outlet settlements, newest period first",
    tags: ["studio"],
    pathParams: [TENANT_ID_PARAM],
    successStatus: 200,
    successDescription:
      "Up to 100 settlements: member cash, uplift and total per outlet per week, with state. `available: false` while PARTNER_OUTLETS is off. Owner and admin only.",
    successSchema: ref("StudioOutletSettlements"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/staff/outlet-settlements",
    summary: "The outlet settlement queue, newest period first, for finance",
    tags: ["staff"],
    pathParams: [],
    queryParams: [
      {
        name: "state",
        description: "Narrows the queue to settlements in this state.",
        required: false,
        schema: {
          type: "string",
          enum: ["open", "approved", "paid", "failed", "account_needed"],
        },
      },
    ],
    successStatus: 200,
    successDescription: "Up to 100 settlements across businesses. Finance only.",
    successSchema: ref("StaffOutletSettlementList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE, VALIDATION_400],
  },
  {
    method: "post",
    path: "/api/staff/outlet-settlements/{settlementId}/approve",
    summary: "Approve a settlement and send its transfer through the payout driver",
    tags: ["staff"],
    pathParams: [SETTLEMENT_ID_PARAM],
    successStatus: 200,
    successDescription:
      "The settlement after the attempt: `paid` with a transfer reference, `account_needed` when the business has no ready payout account, `failed` when the transfer was declined, or still `approved` when the answer was lost and the next sweep repeats it. Repeating it never moves the money twice.",
    successSchema: ref("StaffOutletSettlement"),
    errors: [SETTLEMENT_NOT_FOUND, SETTLEMENT_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
];
