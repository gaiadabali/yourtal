import { FORBIDDEN, PDP_UNAVAILABLE, ref, type RouteDefinition } from "./route-registry-shared";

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
];
