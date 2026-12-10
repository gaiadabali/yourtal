import { z } from "zod";
import {
  BROADCAST_MEDIA,
  CODE_CHANNELS,
  CODE_KINDS,
  MAX_BATCH_SIZE,
  PARTICIPATION_CHANNELS,
  REDEMPTION_STATES,
} from "../participation/participation";
import {
  INBOX_INTEREST_CODES,
  MAX_CODES_PER_KIND,
  OCCUPATION_CODES,
  SPEND_CATEGORY_CODES,
} from "./profile-levels";

/** The three sources a member turns on one by one. `self` rides on `ftr`'s occupation consent. */
export const consentedSourceSchema = z.enum(["occupation", "spending", "inbox"]);
export type ConsentedSource = z.infer<typeof consentedSourceSchema>;

const occupationSchema = z.enum(OCCUPATION_CODES);
const spendSchema = z.enum(SPEND_CATEGORY_CODES);
const inboxSchema = z.enum(INBOX_INTEREST_CODES);

/** `GET /api/me/profile`: the member's own levelled profile. */
export const myProfileSchema = z.object({
  /** Always true: every account is an adult and can be profiled. Kept so the wire shape stays stable. */
  eligible: z.boolean(),
  level: z.number().int().min(1).max(4),
  /** The uplift this level earns on campaign rewards now, in basis points (1000 = +10%). */
  upliftBps: z.number().int().min(0),
  /** What each level earns in this region; level 1 is always 0. */
  levelUpliftBps: z.object({ "2": z.number().int(), "3": z.number().int(), "4": z.number().int() }),
  /** L1 done: interests or a district declared in Me. */
  hasInterestsOrDistrict: z.boolean(),
  /** The GOD Group Privacy Notice is accepted; sources can be turned on only after it. */
  inGod: z.boolean(),
  sources: z.array(
    z.object({
      source: consentedSourceSchema,
      level: z.union([z.literal(2), z.literal(3), z.literal(4)]),
      enabled: z.boolean(),
      /** Category codes held, as stored; empty when off or nothing has arrived yet. */
      codes: z.array(z.string()),
      /** Where the codes came from: `self`, `ftr`, `snapapps` or `spambank`. */
      from: z.array(z.string()),
    }),
  ),
});
export type MyProfile = z.infer<typeof myProfileSchema>;

/** `PUT /api/me/profile/occupation`: the member's own answer; null clears it. */
export const setOccupationSchema = z.object({ occupation: occupationSchema.nullable() });

/** `PUT /api/me/profile/sources/{source}`: turn a source on (consent) or off (withdraw and delete). */
export const setSourceSchema = z.object({ enabled: z.boolean() });

/**
 * `POST /api/partners/profile/attributes` (HMAC-signed, `Authorization:
 * Partner <id>:<hex hmac-sha256 of the raw body>`, plus `Idempotency-Key`).
 * Names the member by partner link or by the pairwise `sub` the partner got
 * from Sign in with YourTal. `codes` REPLACES the set this partner sent
 * before; an empty list clears it.
 */
export const partnerProfileAttributesSchema = z
  .object({
    linkId: z.uuid().optional(),
    subject: z.string().min(1).max(255).optional(),
    /** The partner's own id for this push; a repeat is answered, never applied twice. */
    intakeRef: z.string().min(1).max(120),
    kind: z.enum(["occupation", "spend_category", "inbox_interest"]),
    codes: z.array(z.string().min(2).max(40)).max(MAX_CODES_PER_KIND),
  })
  .refine((body) => (body.linkId === undefined) !== (body.subject === undefined), {
    message: "Name the member by exactly one of linkId or subject.",
  });
export type PartnerProfileAttributes = z.infer<typeof partnerProfileAttributesSchema>;

export const partnerProfileResultSchema = z.object({
  /** `stored`: the set is in place. `consent_required`: nothing stored; the member has not turned this source on. */
  outcome: z.enum(["stored", "consent_required"]),
  codeCount: z.number().int().min(0),
  duplicate: z.boolean(),
});
export type PartnerProfileResult = z.infer<typeof partnerProfileResultSchema>;

/** Studio's targeting on the deeper profile. Empty lists target everyone. */
export const profileTargetsSchema = z.object({
  targetOccupations: z.array(occupationSchema).max(OCCUPATION_CODES.length),
  targetSpendCategories: z.array(spendSchema).max(SPEND_CATEGORY_CODES.length),
});

/** `GET /api/{tenantId}/studio/audience-estimate`. */
export const audienceEstimateSchema = z.object({
  /** Null when the audience is below the floor: never a number that small. */
  reach: z.number().int().nullable(),
  belowFloor: z.boolean(),
  floor: z.number().int(),
});
export type AudienceEstimate = z.infer<typeof audienceEstimateSchema>;

export const inboxCodeSchema = inboxSchema;

/** `POST .../participation-codes`. */
export const createCodeBatchSchema = z
  .object({
    channel: z.enum(CODE_CHANNELS),
    kind: z.enum(CODE_KINDS),
    /** `per_member` batches hold exactly one code. */
    count: z.number().int().min(1).max(MAX_BATCH_SIZE),
    label: z.string().max(80).default(""),
    /** TV or radio; only for a `broadcast_response` batch, so reports can tell them apart. */
    medium: z.enum(BROADCAST_MEDIA).optional(),
  })
  .refine((batch) => batch.medium === undefined || batch.channel === "broadcast_response", {
    path: ["medium"],
    message: "A medium (tv or radio) only applies to a broadcast response batch.",
  });

export const codeBatchSchema = z.object({
  id: z.uuid(),
  channel: z.enum(CODE_CHANNELS),
  kind: z.enum(CODE_KINDS),
  count: z.number().int(),
  label: z.string(),
  /** `null` for any channel but `broadcast_response`, and for older batches. */
  medium: z.enum(BROADCAST_MEDIA).nullable().optional(),
  createdAt: z.string(),
  exported: z.boolean(),
  redemptions: z.object({
    verified: z.number().int(),
    completed: z.number().int(),
    voided: z.number().int(),
  }),
});
export type CodeBatch = z.infer<typeof codeBatchSchema>;

export const redeemCodeSchema = z.object({ code: z.string().min(1).max(40) });

export const redeemResultSchema = z.object({
  redemptionId: z.uuid(),
  campaignId: z.uuid(),
  channel: z.enum(PARTICIPATION_CHANNELS),
  state: z.enum(REDEMPTION_STATES),
  /** Null until the member opens the campaign: starting it attaches the session. */
  sessionId: z.uuid().nullable(),
});
