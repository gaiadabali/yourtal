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

/** docs/16 AA: cash, outlets, trades, the prize vault, and the pool's deposit and refund. */
const CASH_OFF: RouteErrorResponse = {
  status: 409,
  description:
    "`cash_sim_disabled`: this deployment does not run the cash simulation (never in production). " +
    "`top_up_disabled`: top-up is switched off (REWARD_CASH_TOPUP_ENABLED, off by default). " +
    "`terms_not_accepted`: a cash-out or outlet spend needs the current wallet terms accepted (only once published). " +
    "`payout_account_needed`: on the payout rail (REWARD_CASH_OUT_RAIL=payout) a cash-out needs a ready payout account. " +
    "Other codes: `below_minimum`, `above_maximum`, `insufficient_cash`, `identity_check_required`.",
  documented: true,
};

const WALLET_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "No such item, offer, outlet or wallet for the caller.",
  documented: true,
};

const TRADE_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`recipient_not_found`, `trade_to_self`, `item_not_tradeable`, `item_already_offered`, " +
    "`price_needs_cash`, `insufficient_cash`, `not_open`, `feature_off` (a swap while TRADE_SWAP is off), `item_in_handover` (a pickup code or post or email claim is in progress), or `terms_not_accepted` (a priced offer or a swap needs the current wallet terms accepted, once published). A swap of a voucher or with a price is refused as 400 `swap_not_possible`.",
  documented: true,
};

const POOL_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`cash_sim_disabled`, `deposit_already_paid`, `partner_outlets_off` (an uplift line while PARTNER_OUTLETS is off), `uplift_already_funded` or `pool_settled`.",
  documented: true,
};

const SPEND_GONE: RouteErrorResponse = {
  status: 410,
  description: "`spend_expired`: the code is past its 15 minutes.",
  documented: true,
};

const COUNTER_UNAUTHORIZED: RouteErrorResponse = {
  status: 401,
  description: "No device credential presented, or it is unknown or revoked.",
  documented: true,
};

const UUID_PARAM = (name: string, description: string): RoutePathParam => ({
  name,
  description,
  schema: { type: "string", format: "uuid" },
});

const WALLET_COMPLETE_ROUTES: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/basket/cash-ledger",
    summary: "A campaign's cash pool: deposit, payouts, refund and reconciliation rows",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    successStatus: 200,
    successDescription: "The pool and its rows. Simulated: no payment moves.",
    successSchema: ref("CashPoolLedger"),
    errors: [BASKET_NOT_FOUND, POOL_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/basket/deposit",
    summary: "Pay the cash pool's deposit through the simulated rail",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    requestBody: {
      description:
        "Optional. `upliftMinor` also sets aside the uplift line for partner outlets, once (needs PARTNER_OUTLETS). A plain deposit sends no body.",
      schema: ref("PayDeposit"),
    },
    successStatus: 200,
    successDescription: "The pool with its deposit paid; the cash terms are fixed from here.",
    successSchema: ref("CashPoolLedger"),
    errors: [BASKET_NOT_FOUND, POOL_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/cash",
    summary: "The caller's cash: balance, limits, requests and history",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Cash in the region's currency.",
    successSchema: ref("WalletCashDetail"),
    errors: [WALLET_NOT_FOUND, CASH_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/cash/requests",
    summary: "Top up cash, or cash out (simulated rail)",
    tags: ["wallet"],
    pathParams: [],
    requestBody: { description: "Direction and amount.", schema: ref("CreateCashRequest") },
    successStatus: 201,
    successDescription: "The request, pending until the rail settles it.",
    successSchema: ref("CashRequestView"),
    errors: [VALIDATION_400, WALLET_NOT_FOUND, CASH_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/activity",
    summary: "The history behind every holding",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Cash lines and item events, newest first.",
    successSchema: ref("WalletActivity"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/outlets",
    summary: "Partner outlets in the caller's region",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Each outlet with its uplift rate and what its business has left to fund.",
    successSchema: ref("PartnerOutletList"),
    errors: [WALLET_NOT_FOUND, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/outlets/{outletId}/spends",
    summary: "Make a one-time counter code to spend cash at a partner outlet",
    tags: ["wallet"],
    pathParams: [UUID_PARAM("outletId", "The partner outlet.")],
    requestBody: { description: "The cash to spend.", schema: ref("CreateOutletSpend") },
    successStatus: 201,
    successDescription: "The code (shown once) and the funding lines.",
    successSchema: ref("OutletSpendView"),
    errors: [VALIDATION_400, WALLET_NOT_FOUND, CASH_OFF, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/outlet-spends",
    summary: "The caller's partner-outlet spends",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Newest first, without codes.",
    successSchema: {
      type: "object",
      properties: { spends: { type: "array", items: ref("OutletSpendView") } },
      required: ["spends"],
    },
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/trades",
    summary: "The caller's trade offers, sent and received",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Each offer with its audit trail; the other side by avatar only.",
    successSchema: ref("TradeOfferList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/trades",
    summary: "Offer an item to another member by avatar name",
    tags: ["wallet"],
    pathParams: [],
    requestBody: {
      description: "The item, the avatar and an optional cash price.",
      schema: ref("CreateTradeOffer"),
    },
    successStatus: 201,
    successDescription: "The open offer.",
    successSchema: ref("TradeOfferView"),
    errors: [VALIDATION_400, TRADE_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/trades/{offerId}/counter",
    summary: "Answer a received swap with one of your own holdings",
    tags: ["wallet"],
    pathParams: [UUID_PARAM("offerId", "The swap offer.")],
    requestBody: {
      description: "The caller's own prize, instant gift or freebie to put up.",
      schema: ref("CounterTradeOffer"),
    },
    successStatus: 200,
    successDescription: "The offer, now countered; the sender decides.",
    successSchema: ref("TradeOfferView"),
    errors: [VALIDATION_400, WALLET_NOT_FOUND, TRADE_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/trades/{offerId}/{action}",
    summary: "Accept or decline a received offer, or cancel a sent one",
    tags: ["wallet"],
    pathParams: [
      UUID_PARAM("offerId", "The offer."),
      {
        name: "action",
        description: "accept, decline or cancel.",
        schema: { type: "string", enum: ["accept", "decline", "cancel"] },
      },
    ],
    successStatus: 200,
    successDescription:
      "The offer as resolved; on accept the item (and any price) has moved. On a countered swap the sender accepts or declines, and both items move at once.",
    successSchema: ref("TradeOfferView"),
    errors: [WALLET_NOT_FOUND, TRADE_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/wallet/prizes",
    summary: "The prize vault",
    tags: ["wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Every prize with its claim step and claim-by date.",
    successSchema: ref("PrizeVault"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/wallet/prizes/{holdingId}/claim",
    summary: "Take the next step in claiming a prize",
    tags: ["wallet"],
    pathParams: [UUID_PARAM("holdingId", "The prize.")],
    requestBody: { description: "The step.", schema: ref("PrizeClaimAction") },
    successStatus: 200,
    successDescription: "The prize at its new step.",
    successSchema: ref("VaultPrize"),
    errors: [
      VALIDATION_400,
      WALLET_NOT_FOUND,
      { status: 409, description: "`step_not_allowed`.", documented: true },
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "post",
    path: "/api/counter/outlet-spends/lookup",
    summary: "Preview a member's partner-outlet spend code (no money moves)",
    tags: ["counter"],
    pathParams: [],
    requestBody: { description: "The code the member shows.", schema: ref("CounterOutletSpend") },
    successStatus: 200,
    successDescription: "The outlet, the state and the funding lines.",
    successSchema: ref("CounterOutletSpendResult"),
    errors: [VALIDATION_400, COUNTER_UNAUTHORIZED, WALLET_NOT_FOUND, SPEND_GONE, FORBIDDEN],
  },
  {
    method: "post",
    path: "/api/counter/outlet-spends/capture",
    summary: "Capture a partner-outlet spend: member cash off, business uplift drawn",
    tags: ["counter"],
    pathParams: [],
    requestBody: { description: "The code the member shows.", schema: ref("CounterOutletSpend") },
    successStatus: 200,
    successDescription: "The captured spend; a replay answers the same.",
    successSchema: ref("CounterOutletSpendResult"),
    errors: [
      VALIDATION_400,
      COUNTER_UNAUTHORIZED,
      WALLET_NOT_FOUND,
      SPEND_GONE,
      { status: 409, description: "`insufficient_cash` or `spend_not_open`.", documented: true },
      FORBIDDEN,
    ],
  },
];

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
  ...WALLET_COMPLETE_ROUTES,
];
