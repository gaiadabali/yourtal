import * as z from "zod";
import {
  FORBIDDEN,
  PDP_UNAVAILABLE,
  TENANT_ID_PARAM,
  VALIDATION_400,
  arrayOf,
  inlineSchema,
  ref,
  type RouteDefinition,
  type RouteErrorResponse,
  type RoutePathParam,
} from "./route-registry-shared";

/**
 * Profile levels, sister-app profile intake and every-channel participation
 * (owner 2026-12-07).
 */
const CAMPAIGN_ID_PARAM: RoutePathParam = {
  name: "campaignId",
  description: "The campaign the codes open, scoped to the tenant's own business.",
  schema: { type: "string", format: "uuid" },
};

const SOURCE_PARAM: RoutePathParam = {
  name: "source",
  description: "The profile source to switch: occupation, spending or inbox.",
  schema: { type: "string", enum: ["occupation", "spending", "inbox"] },
};

const BATCH_ID_PARAM: RoutePathParam = {
  name: "batchId",
  description: "A code batch of this campaign.",
  schema: { type: "string", format: "uuid" },
};

const REDEMPTION_ID_PARAM: RoutePathParam = {
  name: "redemptionId",
  description: "A member's redemption of one of this campaign's codes.",
  schema: { type: "string", format: "uuid" },
};

const LIST_PARAM = (name: string, what: string) => ({
  name,
  description: `Comma-separated ${what} codes; empty or absent means no filter.`,
  required: false,
  schema: { type: "string" },
});

const PROFILE_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`god_consent_required`: the member has not joined the GOD group notice. " +
    "`source_off`: the occupation source is switched off.",
  documented: true,
};

const TEEN_NOT_PROFILED: RouteErrorResponse = {
  status: 403,
  description: "`teen_not_profiled`: teen accounts are never profiled.",
  documented: true,
};

const NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "No such campaign, batch, redemption or source for this caller.",
  documented: true,
};

const INVALID_PARTNER_SIGNATURE: RouteErrorResponse = {
  status: 401,
  description: "No valid partner signature presented (partners/partner-auth.ts).",
  documented: true,
};

const PARTNER_FORBIDDEN: RouteErrorResponse = {
  status: 403,
  description:
    "`not_a_profile_source`: this partner sends no profile data. " +
    "`teen_not_allowed`: the member is a teen and is never profiled.",
  documented: true,
};

const PARTNER_UNKNOWN_MEMBER: RouteErrorResponse = {
  status: 404,
  description: "`unknown_link` or `unknown_member`: no member matches the link id or subject.",
  documented: true,
};

const PARTNER_LINK_REVOKED: RouteErrorResponse = {
  status: 409,
  description: "`link_revoked`: the member ended this link.",
  documented: true,
};

const EXPORT_REFUSED: RouteErrorResponse = {
  status: 409,
  description: "`already_exported`: plain codes leave the system once; make a new batch.",
  documented: true,
};

const VOID_REFUSED: RouteErrorResponse = {
  status: 409,
  description: "`already_completed`: this participation was already rewarded.",
  documented: true,
};

const BELOW_FLOOR_NOT_APPLICABLE: RouteErrorResponse = {
  status: 404,
  description: "No such business.",
  documented: true,
};

const REDEEM_NOT_FOUND: RouteErrorResponse = {
  status: 404,
  description: "`invalid_code`: the code matches no campaign in the member's region.",
  documented: true,
};

const REDEEM_FORBIDDEN: RouteErrorResponse = {
  status: 403,
  description: "`not_for_teens`: the campaign is not open to teen accounts.",
  documented: true,
};

const REDEEM_REFUSED: RouteErrorResponse = {
  status: 409,
  description:
    "`code_used` (a one-use code someone redeemed), `already_redeemed` (this member " +
    "already took part with it) or `campaign_not_running`.",
  documented: true,
};

export const LEVELS_ROUTE_DEFINITIONS: readonly RouteDefinition[] = [
  {
    method: "get",
    path: "/api/me/profile",
    summary: "The caller's profile level, sources and pay uplift",
    tags: ["me", "profile"],
    pathParams: [],
    successStatus: 200,
    successDescription: "Level 1-4, each source's switch, the occupation and the uplift.",
    successSchema: ref("MyProfile"),
    errors: [FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "put",
    path: "/api/me/profile/occupation",
    summary: "Set or clear the caller's occupation",
    tags: ["me", "profile"],
    pathParams: [],
    requestBody: {
      description: "A known occupation code, or null to clear it.",
      schema: ref("SetOccupation"),
    },
    successStatus: 200,
    successDescription: "The profile after the change.",
    successSchema: ref("MyProfile"),
    errors: [VALIDATION_400, TEEN_NOT_PROFILED, PROFILE_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "put",
    path: "/api/me/profile/sources/{source}",
    summary: "Switch one profile source on or off (records consent; off erases its data)",
    tags: ["me", "profile"],
    pathParams: [SOURCE_PARAM],
    requestBody: {
      description: "Whether the source is switched on.",
      schema: ref("SetSource"),
    },
    successStatus: 200,
    successDescription: "The profile after the change.",
    successSchema: ref("MyProfile"),
    errors: [
      VALIDATION_400,
      TEEN_NOT_PROFILED,
      NOT_FOUND,
      PROFILE_REFUSED,
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
  {
    method: "post",
    path: "/api/partners/profile/attributes",
    summary: "A sister app sends profile codes for a linked member (occupation, spending, inbox)",
    tags: ["partners"],
    pathParams: [],
    requestBody: {
      description:
        "Signed with `Authorization: Partner <id>:<hex hmac-sha256 of the raw body>`. " +
        "Replaces that source's codes; a repeated intakeRef is answered as a duplicate.",
      schema: ref("PartnerProfileAttributes"),
    },
    successStatus: 200,
    successDescription:
      "`stored` when the member is in GOD and the source is on; `consent_required` otherwise.",
    successSchema: ref("PartnerProfileResult"),
    errors: [
      VALIDATION_400,
      INVALID_PARTNER_SIGNATURE,
      PARTNER_FORBIDDEN,
      PARTNER_UNKNOWN_MEMBER,
      PARTNER_LINK_REVOKED,
    ],
  },
  {
    method: "get",
    path: "/api/{tenantId}/studio/audience-estimate",
    summary: "How many consenting adults a profile-targeted campaign would reach",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM],
    queryParams: [
      LIST_PARAM("occupations", "occupation"),
      LIST_PARAM("spend", "spending category"),
      LIST_PARAM("districts", "district"),
    ],
    successStatus: 200,
    successDescription: "The reach, or null with belowFloor when under the privacy floor.",
    successSchema: ref("AudienceEstimate"),
    errors: [VALIDATION_400, BELOW_FLOOR_NOT_APPLICABLE, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "get",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/participation-codes",
    summary: "A campaign's participation code batches with redemption counts",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    successStatus: 200,
    successDescription: "Every batch, newest first.",
    successSchema: {
      type: "object",
      properties: { batches: arrayOf("CodeBatch") },
      required: ["batches"],
    },
    errors: [NOT_FOUND, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/participation-codes",
    summary: "Make a batch of one-use codes, or one shared per-member code",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM],
    requestBody: {
      description: "Kind, channel, count (1 for per_member) and a label.",
      schema: ref("CreateCodeBatch"),
    },
    successStatus: 201,
    successDescription: "The new batch.",
    successSchema: ref("CodeBatch"),
    errors: [VALIDATION_400, NOT_FOUND, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/participation-codes/{batchId}/export",
    summary: "Export a batch's plain codes as CSV, once",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM, BATCH_ID_PARAM],
    successStatus: 200,
    successDescription: "CSV with the header `code,channel,kind,label`.",
    successSchema: { type: "string" },
    successContentType: "text/csv",
    errors: [NOT_FOUND, EXPORT_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/{tenantId}/studio/campaigns/{campaignId}/participation-redemptions/{redemptionId}/void",
    summary: "Void a redemption that has not been rewarded",
    tags: ["studio", "campaign"],
    pathParams: [TENANT_ID_PARAM, CAMPAIGN_ID_PARAM, REDEMPTION_ID_PARAM],
    successStatus: 200,
    successDescription: "The redemption is voided.",
    successSchema: inlineSchema(z.object({ state: z.literal("voided") })),
    errors: [NOT_FOUND, VOID_REFUSED, FORBIDDEN, PDP_UNAVAILABLE],
  },
  {
    method: "post",
    path: "/api/participation/redeem",
    summary: "A member enters a code from print, mail, a text, an event, sampling or broadcast",
    tags: ["participation"],
    pathParams: [],
    requestBody: {
      description: "The code as printed; spaces, dashes and case are ignored.",
      schema: ref("RedeemCode"),
    },
    successStatus: 200,
    successDescription: "A verified redemption; opening the campaign then starts its session.",
    successSchema: ref("RedeemResult"),
    errors: [
      VALIDATION_400,
      REDEEM_NOT_FOUND,
      REDEEM_FORBIDDEN,
      REDEEM_REFUSED,
      FORBIDDEN,
      PDP_UNAVAILABLE,
    ],
  },
];
