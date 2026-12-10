import {
  audienceEstimateSchema,
  codeBatchSchema,
  consentedSourceSchema,
  createCodeBatchSchema,
  inboxCodeSchema,
  myProfileSchema,
  partnerProfileAttributesSchema,
  partnerProfileResultSchema,
  profileTargetsSchema,
  redeemCodeSchema,
  redeemResultSchema,
  setOccupationSchema,
  setSourceSchema,
} from "../profile/profile-api";
import type { ContractComponent } from "./schema-registry";

/** Profile levels, sister-app intake and every-channel participation (owner 2026-12-07). */
export const LEVELS_CONTRACT_COMPONENTS: readonly ContractComponent[] = [
  {
    id: "ConsentedSource",
    schema: consentedSourceSchema,
    description: "A profile source a member switches on: occupation, spending or inbox.",
    crossFieldRules: [],
  },
  {
    id: "MyProfile",
    schema: myProfileSchema,
    description:
      "The member's profile level (1-4), each source's switch, the occupation and the pay uplift the level earns.",
    crossFieldRules: [],
  },
  {
    id: "SetOccupation",
    schema: setOccupationSchema,
    description: "Set the member's own occupation, or null to clear it.",
    crossFieldRules: [],
  },
  {
    id: "SetSource",
    schema: setSourceSchema,
    description: "Switch one profile source on or off; off erases that source's data.",
    crossFieldRules: [],
  },
  {
    id: "PartnerProfileAttributes",
    schema: partnerProfileAttributesSchema,
    description:
      "A sister app's profile codes for one linked member. Replaces that source's codes; intakeRef makes a resend a duplicate.",
    crossFieldRules: ["Exactly one of linkId and subject is given."],
  },
  {
    id: "PartnerProfileResult",
    schema: partnerProfileResultSchema,
    description:
      "Whether the codes were stored, or the member's consent is needed first, and whether this was a resend.",
    crossFieldRules: [],
  },
  {
    id: "ProfileTargets",
    schema: profileTargetsSchema,
    description: "The occupations and spending categories a campaign hand-picks.",
    crossFieldRules: [],
  },
  {
    id: "AudienceEstimate",
    schema: audienceEstimateSchema,
    description:
      "How many consenting adults a targeting would reach; null with belowFloor when under the privacy floor.",
    crossFieldRules: [],
  },
  {
    id: "InboxCode",
    schema: inboxCodeSchema,
    description: "An inbox interest code SpamBank sends.",
    crossFieldRules: [],
  },
  {
    id: "CreateCodeBatch",
    schema: createCodeBatchSchema,
    description: "A new batch of participation codes for an off-line channel.",
    crossFieldRules: ["medium (tv or radio) is only valid when channel is broadcast_response."],
  },
  {
    id: "CodeBatch",
    schema: codeBatchSchema,
    description: "A batch of participation codes with its redemption counts.",
    crossFieldRules: [],
  },
  {
    id: "RedeemCode",
    schema: redeemCodeSchema,
    description: "A code a member enters; spaces, dashes and case are ignored.",
    crossFieldRules: [],
  },
  {
    id: "RedeemResult",
    schema: redeemResultSchema,
    description:
      "A member's redemption: verified until the session completes it, or voided by the business.",
    crossFieldRules: [],
  },
];
