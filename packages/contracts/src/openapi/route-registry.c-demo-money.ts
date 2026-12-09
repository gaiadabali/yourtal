import {
  FORBIDDEN,
  PDP_UNAVAILABLE,
  VALIDATION_400,
  arrayOf,
  ref,
  type RouteDefinition,
  type RoutePathParam,
  type RouteErrorResponse,
} from "./route-registry-shared";

const TERMS_FEATURE_PARAM: RoutePathParam = {
  name: "feature",
  description: "The feature the terms cover: `cash_out`, `outlets` or `trading`.",
  schema: { type: "string", enum: ["cash_out", "outlets", "trading"] },
};

const TERMS_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`terms_not_published`: the wallet terms are switched off, so there is nothing to accept. " +
    "`terms_version_mismatch`: the version sent is not the current one.",
  documented: true,
};

const TERMS_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "No such feature, or no wallet for the caller.",
  documented: true,
};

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
  {
    method: "get",
    path: "/api/public/wallet-terms",
    summary: "Whether the wallet terms are published, and which version",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "Public. `published: false` and a null version until the legal text is live.",
    successSchema: ref("PublicWalletTerms"),
    errors: [],
  },
  {
    method: "get",
    path: "/api/wallet/terms",
    summary: "Which wallet terms the caller has accepted",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "Per feature, whether the current version is accepted. All false while unpublished.",
    successSchema: ref("WalletTermsAcceptance"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/terms/{feature}/accept",
    summary: "Accept the current wallet terms for one feature",
    tags: ["wallet"],
    pathParams: [TERMS_FEATURE_PARAM],
    requestBody: { description: "The version the member read.", schema: ref("AcceptWalletTerms") },
    successStatus: 200,
    successDescription: "The caller's acceptance after this one. Accepting twice changes nothing.",
    successSchema: ref("WalletTermsAcceptance"),
    errors: [VALIDATION_400, TERMS_NOT_FOUND, TERMS_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
];
