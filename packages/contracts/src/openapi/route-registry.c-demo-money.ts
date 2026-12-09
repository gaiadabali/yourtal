import {
  FORBIDDEN,
  PDP_UNAVAILABLE,
  VALIDATION_400,
  arrayOf,
  ref,
  type RouteDefinition,
} from "./route-registry-shared";

/** WP1 (plan 2026-12-09): the simulations register, member cash-out, wallet terms. */
export const DEMO_MONEY_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/staff/simulations",
    summary: "Every simulated money or vendor leg, its switch and mode",
    tags: ["staff"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "One row per leg. Modes are fixed words; no variable's value is ever returned.",
    successSchema: ref("StaffSimulations"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/staff/cash-outs",
    summary: "The cash-out queue, newest first, for finance",
    tags: ["staff"],
    pathParams: [],
    queryParams: [
      {
        name: "state",
        description: "Narrows the queue to cash-out requests in this state.",
        required: false,
        schema: { type: "string", enum: ["pending", "paid", "refused"] },
      },
    ],
    successStatus: 200,
    successDescription:
      "Up to 100 cash-out requests, newest first, each with its payout status and the payout account's last four digits. Read only.",
    successSchema: arrayOf("StaffCashOutRow"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE, VALIDATION_400],
  },
];
