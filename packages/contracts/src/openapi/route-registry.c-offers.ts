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

/** Competitions, the tender and the discount library's search, docs/16 AB. */
const COMPETITION_ID: RoutePathParam = {
  name: "competitionId",
  description: "The competition.",
  schema: { type: "string", format: "uuid" },
};
const TENDER_ID: RoutePathParam = {
  name: "tenderId",
  description: "The tender.",
  schema: { type: "string", format: "uuid" },
};

const COMPETITION_404: RouteErrorResponse = {
  status: 404,
  description: "`competition_not_found`: no such competition here.",
  documented: true,
};
const COMPETITION_403: RouteErrorResponse = {
  status: 403,
  description:
    "Not allowed (PDP), or `competitions_not_permitted`: this business has no permit for the jurisdiction and this deployment runs no staging simulation.",
  documented: true,
};
const COMPETITION_409: RouteErrorResponse = {
  status: 409,
  description:
    "`competition_closed`, `competition_not_open_yet`, `competition_already_entered`, `competition_not_closed`, `competition_already_drawn` or `competition_jurisdiction_region`.",
  documented: true,
};
const GOD_DRAW_404: RouteErrorResponse = {
  status: 404,
  description:
    "`god_draw_off`: GOD's draw is switched off here, or `competition_not_found` (the house business, or a draw that is not GOD's).",
  documented: true,
};
const GOD_DRAW_409: RouteErrorResponse = {
  status: 409,
  description:
    "`god_draw_already_open` (one open GOD draw per state), `competition_jurisdiction_region`, `competition_not_closed` or `competition_already_drawn`.",
  documented: true,
};
const TOO_MANY: RouteErrorResponse = {
  status: 429,
  description:
    "Too many requests, or `tender_limit_reached` (open tenders, posts a day, bids a day).",
  documented: false,
};
const TENDER_404: RouteErrorResponse = {
  status: 404,
  description: "`tender_not_found` or `tender_bid_not_found`.",
  documented: true,
};
const TENDER_403: RouteErrorResponse = {
  status: 403,
  description:
    "Not allowed (PDP), or `tender_not_a_counter_business`: only businesses with a counter bid.",
  documented: true,
};
const TENDER_409: RouteErrorResponse = {
  status: 409,
  description: "`tender_closed`, `tender_bid_exists` or `tender_bid_expired`.",
  documented: true,
};
const BAD_QUERY: RouteErrorResponse = {
  status: 400,
  description: "`invalid_query`, or `region_required` for a signed-out caller with no region.",
  documented: true,
};

const studio = (path: string): string => `/api/{tenantId}/studio/${path}`;

export const OFFERS_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  // --- Studio: competitions ---
  {
    method: "get",
    path: studio("competitions"),
    summary: "A business's competitions and whether it may run them",
    tags: ["studio", "competition"],
    pathParams: [TENANT_ID_PARAM],
    successStatus: 200,
    successDescription: "Newest first, with each draw and winning avatar.",
    successSchema: ref("StudioCompetitionList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: studio("competitions"),
    summary: "Create a competition",
    tags: ["studio", "competition"],
    pathParams: [TENANT_ID_PARAM],
    requestBody: { description: "The competition.", schema: ref("CreateCompetition") },
    successStatus: 201,
    successDescription: "Created, with the seed commitment fixed before anyone enters.",
    successSchema: ref("StudioCompetition"),
    errors: [
      VALIDATION_400,
      COMPETITION_403,
      COMPETITION_404,
      COMPETITION_409,
      TOO_MANY,
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "get",
    path: studio("competitions/{competitionId}/entries"),
    summary: "A competition's entries, as avatars",
    tags: ["studio", "competition"],
    pathParams: [TENANT_ID_PARAM, COMPETITION_ID],
    successStatus: 200,
    successDescription: "In draw order. Avatar name and really issued handles only.",
    successSchema: ref("BusinessCompetitionEntryList"),
    errors: [COMPETITION_404, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: studio("competitions/{competitionId}/draw"),
    summary: "Draw a closed competition's winner",
    tags: ["studio", "competition"],
    pathParams: [TENANT_ID_PARAM, COMPETITION_ID],
    successStatus: 200,
    successDescription:
      "Drawn: the seed is revealed, the prize is in the winner's wallet and the winner is told.",
    successSchema: ref("StudioCompetition"),
    errors: [COMPETITION_403, COMPETITION_404, COMPETITION_409, PDP_UNAVAILABLE],
  },
  // --- members: competitions ---
  {
    method: "get",
    path: "/api/competitions",
    summary: "Competitions open to the caller",
    tags: ["competition"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Open ones first, then those closed in the last 30 days.",
    successSchema: ref("MemberCompetitionList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/competitions/mine",
    summary: "The caller's own entries",
    tags: ["competition"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Newest entry first.",
    successSchema: ref("MemberCompetitionList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/competitions/god-draw",
    summary: "Where the caller stands with GOD's draw",
    tags: ["competition"],
    pathParams: [],
    successStatus: 200,
    successDescription:
      "`off` while GOD's draw is switched off; otherwise entered, not yet entered, no draw, or why not (no area set, or an area across a state line).",
    successSchema: ref("MemberGodDraw"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/competitions/{competitionId}",
    summary: "One competition",
    tags: ["competition"],
    pathParams: [COMPETITION_ID],
    successStatus: 200,
    successDescription: "The competition, the caller's entry and, once drawn, the result.",
    successSchema: ref("MemberCompetition"),
    errors: [COMPETITION_404, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/competitions/{competitionId}/entry-form",
    summary: "The entry form, filled from the caller's avatar",
    tags: ["competition"],
    pathParams: [COMPETITION_ID],
    successStatus: 200,
    successDescription: "Nothing in it is typed by the member.",
    successSchema: ref("CompetitionEntryForm"),
    errors: [COMPETITION_404, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/competitions/{competitionId}/entries",
    summary: "Enter with the avatar, once",
    tags: ["competition"],
    pathParams: [COMPETITION_ID],
    successStatus: 201,
    successDescription: "Entered; the entry is also in the wallet until the draw.",
    successSchema: ref("MemberCompetition"),
    errors: [COMPETITION_404, COMPETITION_409, FORBIDDEN, TOO_MANY, PDP_UNAVAILABLE],
  },
  // --- staff: GOD's audit and permits ---
  {
    method: "get",
    path: "/api/staff/competitions",
    summary: "Every competition, for GOD's audit",
    tags: ["staff", "competition"],
    pathParams: [],
    successStatus: 200,
    successDescription: "The newest 200, and whether GOD's draw is switched on.",
    successSchema: ref("StaffCompetitionList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/staff/competitions/god-draws",
    summary: "Create GOD's draw for one state",
    tags: ["staff", "competition"],
    pathParams: [],
    requestBody: {
      description: "The draw: title, example prize, period, terms and the state.",
      schema: ref("CreateCompetition"),
    },
    successStatus: 201,
    successDescription:
      "Created on the house business, seed committed. A demo (`staging_simulation`) until GOD's permit for the state is recorded; no prize is funded.",
    successSchema: ref("StudioCompetition"),
    errors: [
      VALIDATION_400,
      COMPETITION_403,
      GOD_DRAW_404,
      GOD_DRAW_409,
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "post",
    path: "/api/staff/competitions/{competitionId}/draw",
    summary: "Draw one of GOD's draws",
    tags: ["staff", "competition"],
    pathParams: [COMPETITION_ID],
    successStatus: 200,
    successDescription:
      "Drawn with the committed seed, revealed so anyone can recompute the winner. No prize is issued while prize funding is open.",
    successSchema: ref("StudioCompetition"),
    errors: [COMPETITION_403, GOD_DRAW_404, GOD_DRAW_409, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/staff/competitions/{competitionId}/audit",
    summary: "One competition's audit trail",
    tags: ["staff", "competition"],
    pathParams: [COMPETITION_ID],
    successStatus: 200,
    successDescription: "The competition, its draw and every recorded step.",
    successSchema: ref("CompetitionAudit"),
    errors: [COMPETITION_404, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "put",
    path: "/api/staff/competitions/permits",
    summary: "Record or revoke a business's competition permit",
    tags: ["staff", "competition"],
    pathParams: [],
    requestBody: {
      description: "One business, one jurisdiction.",
      schema: ref("SetCompetitionPermit"),
    },
    successStatus: 200,
    successDescription: "The permit as stored.",
    successSchema: ref("CompetitionPermit"),
    errors: [VALIDATION_400, COMPETITION_404, COMPETITION_409, FORBIDDEN, PDP_UNAVAILABLE],
  },
  // --- the discount library ---
  {
    method: "get",
    path: "/api/store/library/search",
    summary: "Coupons that fit what the caller is about to buy",
    tags: ["store"],
    pathParams: [],
    queryParams: [
      {
        name: "q",
        description: "What they are about to buy, 2 to 120 characters.",
        required: true,
        schema: { type: "string" },
      },
      {
        name: "district",
        description: "Their area; ranks coupons there higher.",
        required: false,
        schema: { type: "string" },
      },
      {
        name: "region",
        description: "Required when signed out; ignored otherwise unless it differs.",
        required: false,
        schema: { type: "string", enum: ["AU", "ID"] },
      },
      {
        name: "limit",
        description: "1 to 30, default 20.",
        required: false,
        schema: { type: "integer", minimum: 1, maximum: 30 },
      },
    ],
    successStatus: 200,
    successDescription: "Ranked by relevance, then area, then points price; worth shown first.",
    successSchema: ref("LibrarySearchResult"),
    errors: [BAD_QUERY, TOO_MANY],
  },
  // --- members: tenders ---
  {
    method: "get",
    path: "/api/tenders",
    summary: "The caller's tenders and their offers",
    tags: ["tender"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Newest first.",
    successSchema: ref("MemberTenderList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/tenders/awards",
    summary: "Simulated vouchers won through tenders",
    tags: ["tender", "wallet"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Newest first.",
    successSchema: ref("TenderAwardList"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/tenders",
    summary: "Put a purchase up for offers",
    tags: ["tender"],
    pathParams: [],
    requestBody: { description: "The purchase.", schema: ref("PostTender") },
    successStatus: 201,
    successDescription: "Open for offers until closesAt.",
    successSchema: ref("MemberTender"),
    errors: [VALIDATION_400, FORBIDDEN, TOO_MANY, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/tenders/{tenderId}",
    summary: "One of the caller's tenders",
    tags: ["tender"],
    pathParams: [TENDER_ID],
    successStatus: 200,
    successDescription: "With its offers, lowest price first.",
    successSchema: ref("MemberTender"),
    errors: [TENDER_404, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/tenders/{tenderId}/accept",
    summary: "Accept one offer",
    tags: ["tender"],
    pathParams: [TENDER_ID],
    requestBody: { description: "The offer.", schema: ref("AcceptOffer") },
    successStatus: 200,
    successDescription:
      "Accepted: the voucher (simulated) is in the wallet and the other bidders are told.",
    successSchema: ref("MemberTender"),
    errors: [VALIDATION_400, TENDER_404, TENDER_409, FORBIDDEN, PDP_UNAVAILABLE],
  },
  // --- Studio: tenders ---
  {
    method: "get",
    path: studio("tenders"),
    summary: "Open tenders a counter business may bid on",
    tags: ["studio", "tender"],
    pathParams: [TENANT_ID_PARAM],
    queryParams: [
      {
        name: "category",
        description: "Only this category.",
        required: false,
        schema: { type: "string" },
      },
    ],
    successStatus: 200,
    successDescription: "Open ones first, then ones this business bid on in the last 30 days.",
    successSchema: ref("OpenTenderList"),
    errors: [TENDER_403, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: studio("tenders/{tenderId}/bids"),
    summary: "Make this business's one offer on a tender",
    tags: ["studio", "tender"],
    pathParams: [TENANT_ID_PARAM, TENDER_ID],
    requestBody: { description: "The offer.", schema: ref("PlaceTenderBid") },
    successStatus: 201,
    successDescription: "The tender with this business's offer on it.",
    successSchema: ref("OpenTender"),
    errors: [VALIDATION_400, TENDER_403, TENDER_404, TENDER_409, TOO_MANY, PDP_UNAVAILABLE],
  },
];
