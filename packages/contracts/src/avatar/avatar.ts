import * as z from "zod";

/**
 * The member's avatar: the identity businesses deal with instead of the person. A generated name
 * (adjective + animal, never typed by the member), the Spambank address as its email, and a phone
 * number and P.O. Box issued by a contact provider once one is contracted.
 */

/** Regenerations allowed in any rolling 24 hours. */
export const AVATAR_REGENERATIONS_PER_DAY = 3;

/** "Brave Otter", or "Brave Otter 42" once the plain pairs run short. Two words, each capitalised. */
export const AVATAR_NAME_PATTERN = /^[A-Z][a-z]{2,11} [A-Z][a-z]{2,11}( [1-9][0-9])?$/;
export const avatarNameSchema = z.string().regex(AVATAR_NAME_PATTERN);

/**
 * One contact handle of the avatar. `not_issued` is a slot waiting for a provider (or, for the
 * email, a mailbox the member has not switched on); `not_allowed` means the account may not have
 * one (a teen, or an account on hold).
 */
export const avatarContactSchema = z.discriminatedUnion("state", [
  z.object({
    state: z.literal("issued"),
    value: z.string().min(1).max(200),
    /** Issued by the simulated provider: a demo value that reaches nobody. */
    simulated: z.boolean(),
  }),
  z.object({ state: z.literal("not_issued") }),
  z.object({ state: z.literal("not_allowed") }),
]);
export type AvatarContact = z.infer<typeof avatarContactSchema>;

/** `GET /api/avatar/me` and `POST /api/avatar/me/name`. */
export const avatarSchema = z.object({
  name: avatarNameSchema,
  email: avatarContactSchema,
  phone: avatarContactSchema,
  poBox: avatarContactSchema,
  regenerations: z.object({
    remaining: z.number().int().min(0).max(AVATAR_REGENERATIONS_PER_DAY),
    /** When the oldest regeneration in the window stops counting; null when none count. */
    resetsAt: z.iso.datetime().nullable(),
  }),
});
export type Avatar = z.infer<typeof avatarSchema>;

export const AVATAR_ERROR_CODES = ["avatar_regeneration_limit", "avatar_unavailable"] as const;
export type AvatarErrorCode = (typeof AVATAR_ERROR_CODES)[number];

/** 429 from `POST /api/avatar/me/name` once the day's regenerations are used. */
export const avatarRegenerationLimitSchema = z.object({
  code: z.literal("avatar_regeneration_limit"),
  message: z.string(),
  resetsAt: z.iso.datetime(),
});

/**
 * The only shape in which a member may reach a business: the avatar, never the person. Any
 * business-facing response, report, export or webhook that needs to name a member uses this, and
 * `business-facing-identity.test.ts` fails a business-facing schema that carries anything else.
 */
export const businessFacingMemberSchema = z
  .object({
    avatarName: avatarNameSchema,
    avatarEmail: z.string().nullable(),
    avatarPhone: z.string().nullable(),
    avatarPoBox: z.string().nullable(),
  })
  .strict();
export type BusinessFacingMember = z.infer<typeof businessFacingMemberSchema>;

const issuedValue = (contact: AvatarContact): string | null =>
  contact.state === "issued" && !contact.simulated ? contact.value : null;

/** What a business may be told about a member. Simulated contacts never leave the app. */
export function toBusinessFacingMember(avatar: Avatar): BusinessFacingMember {
  return {
    avatarName: avatar.name,
    avatarEmail: issuedValue(avatar.email),
    avatarPhone: issuedValue(avatar.phone),
    avatarPoBox: issuedValue(avatar.poBox),
  };
}

/**
 * Field names that identify the real person. A business-facing schema must contain none of them,
 * at any depth (see `business-facing-identity.test.ts`). Matched case-insensitively against each
 * property name with `_` removed.
 */
export const REAL_IDENTITY_FIELD_PATTERNS: readonly RegExp[] = [
  /email/,
  /phone/,
  /mobile/,
  /displayname/,
  /realname/,
  /fullname/,
  /firstname/,
  /lastname/,
  /givenname/,
  /surname/,
  /address/,
  /postcode/,
  /dateofbirth/,
  /^dob$/,
  /birth/,
  /guardian/,
  /^userid$/,
  /^memberid$/,
  /^viewerid$/,
  /^subjectid$/,
  /^ownerid$/,
  /^holderid$/,
];

/** The avatar's own fields are the exception: they are what a business is allowed to see. */
export const AVATAR_FIELD_NAMES: ReadonlySet<string> = new Set(
  Object.keys(businessFacingMemberSchema.shape),
);
