import * as z from "zod";
import { avatarNameSchema } from "../avatar/avatar";
import { AU_STATES } from "../business/business";
import { regionSchema } from "../region/region";
import { handoverMethodsSchema } from "../reward/handover-method";

/**
 * docs/16 AB: competitions. A business runs one (prize, dates, terms), members enter once with
 * their avatar, the business draws a winner from a seed committed at creation, and GOD audits it.
 * Adults only. A chance draw needs a permit: production runs one only for a business whose permit
 * for that jurisdiction an admin has recorded; elsewhere it runs as a named staging simulation.
 */

export const COMPETITION_JURISDICTIONS = [...AU_STATES, "ID"] as const;
export const competitionJurisdictionSchema = z.enum(COMPETITION_JURISDICTIONS);
export type CompetitionJurisdiction = z.infer<typeof competitionJurisdictionSchema>;

/** `staging_simulation`: no permit, never in production, labelled as such everywhere. */
export const competitionModeSchema = z.enum(["staging_simulation", "permitted"]);
export type CompetitionMode = z.infer<typeof competitionModeSchema>;

export const competitionStateSchema = z.enum(["open", "drawn", "cancelled"]);
export type CompetitionState = z.infer<typeof competitionStateSchema>;

/** Who runs it: the business (its own draw), or GOD's house draw (WP5-T3, staff-run). */
export const competitionPromoterSchema = z.enum(["business", "god"]);
export type CompetitionPromoter = z.infer<typeof competitionPromoterSchema>;

/** How a winner index comes from the seed; recorded with every draw. */
export const DRAW_ALGORITHM = "hmac-sha256(seed, competitionId:entriesDigest) mod n, v1";

const MAX_RUN_MS = 366 * 24 * 60 * 60 * 1000;

export const createCompetitionSchema = z
  .object({
    title: z.string().trim().min(3).max(80),
    prizeTitle: z.string().trim().min(1).max(80),
    prizeDescription: z.string().trim().max(500).default(""),
    prizeValidDays: z.number().int().min(1).max(365).default(30),
    /** How the winner receives the prize; omitted means the counter. */
    prizeHandoverMethods: handoverMethodsSchema.default(["counter"]),
    terms: z.string().trim().min(20).max(5000),
    opensAt: z.iso.datetime(),
    closesAt: z.iso.datetime(),
    /** The AU state or territory it runs under (its permit), or ID. */
    jurisdiction: competitionJurisdictionSchema,
  })
  .refine((c) => Date.parse(c.closesAt) > Date.parse(c.opensAt), {
    message: "closesAt must be after opensAt",
    path: ["closesAt"],
  })
  .refine((c) => Date.parse(c.closesAt) - Date.parse(c.opensAt) <= MAX_RUN_MS, {
    message: "a competition runs for at most a year",
    path: ["closesAt"],
  });
export type CreateCompetition = z.infer<typeof createCompetitionSchema>;

/** The draw as recorded: anyone holding the entry list can recompute the winner. */
export const competitionDrawSchema = z.object({
  algorithm: z.string(),
  seed: z.string().regex(/^[0-9a-f]{64}$/),
  entriesDigest: z.string().regex(/^[0-9a-f]{64}$/),
  entryCount: z.number().int().min(0),
  winnerIndex: z.number().int().min(0).nullable(),
  drawnAt: z.iso.datetime(),
});
export type CompetitionDraw = z.infer<typeof competitionDrawSchema>;

/** What a member sees of a competition. */
export const memberCompetitionSchema = z.object({
  competitionId: z.uuid(),
  businessName: z.string(),
  region: regionSchema,
  promoter: competitionPromoterSchema,
  mode: competitionModeSchema,
  title: z.string(),
  prizeTitle: z.string(),
  prizeDescription: z.string(),
  terms: z.string(),
  opensAt: z.iso.datetime(),
  closesAt: z.iso.datetime(),
  state: competitionStateSchema,
  /** sha256 of the draw seed, fixed before anyone entered. */
  seedCommitment: z.string().regex(/^[0-9a-f]{64}$/),
  entered: z.boolean(),
  enteredAt: z.iso.datetime().nullable(),
  /** Set once drawn: whether the caller won. */
  won: z.boolean().nullable(),
  draw: competitionDrawSchema.nullable(),
});
export type MemberCompetition = z.infer<typeof memberCompetitionSchema>;

export const memberCompetitionListSchema = z.object({
  competitions: z.array(memberCompetitionSchema),
});
export type MemberCompetitionList = z.infer<typeof memberCompetitionListSchema>;

/** One entry as the business sees it: the avatar only (businessFacingMemberSchema's fields). */
export const businessCompetitionEntrySchema = z
  .object({
    entryId: z.uuid(),
    avatarName: avatarNameSchema,
    avatarEmail: z.string().nullable(),
    avatarPhone: z.string().nullable(),
    avatarPoBox: z.string().nullable(),
    contactVia: z.enum(["avatar_contacts", "avatar_email"]),
    enteredAt: z.iso.datetime(),
  })
  .strict();
export type BusinessCompetitionEntry = z.infer<typeof businessCompetitionEntrySchema>;

/** A competition as the business that runs it (and GOD's auditor) sees it. */
export const studioCompetitionSchema = z.object({
  competitionId: z.uuid(),
  region: regionSchema,
  jurisdiction: competitionJurisdictionSchema,
  promoter: competitionPromoterSchema,
  mode: competitionModeSchema,
  title: z.string(),
  prizeTitle: z.string(),
  prizeDescription: z.string(),
  prizeValidDays: z.number().int(),
  prizeHandoverMethods: handoverMethodsSchema,
  terms: z.string(),
  opensAt: z.iso.datetime(),
  closesAt: z.iso.datetime(),
  state: competitionStateSchema,
  seedCommitment: z.string(),
  entryCount: z.number().int().min(0),
  draw: competitionDrawSchema.nullable(),
  winner: businessCompetitionEntrySchema.nullable(),
});
export type StudioCompetition = z.infer<typeof studioCompetitionSchema>;

export const studioCompetitionListSchema = z.object({
  competitions: z.array(studioCompetitionSchema),
  /** Whether this deployment and this business may run competitions, and how. */
  availability: z.object({
    mode: competitionModeSchema.nullable(),
    permittedJurisdictions: z.array(competitionJurisdictionSchema),
    /** Whether the prize handover picker is shown (REWARD_HANDOVERS). */
    handoversAvailable: z.boolean(),
    /** Whether Studio shows "Message avatar" (AVATAR_MESSAGES and AVATAR_INBOX both on). */
    messagesAvailable: z.boolean(),
  }),
});
export type StudioCompetitionList = z.infer<typeof studioCompetitionListSchema>;

export const businessCompetitionEntryListSchema = z.object({
  entries: z.array(businessCompetitionEntrySchema),
});

/** One audit row, for GOD's review. Actor refs are ids, never names or contacts. */
export const competitionAuditRowSchema = z.object({
  action: z.enum(["created", "entered", "drawn", "winner_notified", "prize_issued", "cancelled"]),
  actorKind: z.enum(["business_user", "member", "system", "staff"]),
  actorRef: z.string(),
  detail: z.record(z.string(), z.unknown()),
  at: z.iso.datetime(),
});
export const competitionAuditSchema = z.object({
  competition: studioCompetitionSchema,
  businessId: z.uuid(),
  rows: z.array(competitionAuditRowSchema),
});
export type CompetitionAudit = z.infer<typeof competitionAuditSchema>;

/** An admin records (or revokes) a business's permit for one jurisdiction. */
export const setCompetitionPermitSchema = z
  .object({
    businessId: z.uuid(),
    jurisdiction: competitionJurisdictionSchema,
    status: z.enum(["granted", "revoked"]),
    permitRef: z.string().trim().min(1).max(80).optional(),
  })
  .refine((p) => p.status !== "granted" || p.permitRef !== undefined, {
    message: "a granted permit needs its permit number",
    path: ["permitRef"],
  });
export type SetCompetitionPermit = z.infer<typeof setCompetitionPermitSchema>;

export const competitionPermitSchema = z.object({
  businessId: z.uuid(),
  region: regionSchema,
  jurisdiction: competitionJurisdictionSchema,
  status: z.enum(["granted", "revoked"]),
  permitRef: z.string().nullable(),
  setAt: z.iso.datetime(),
});
export type CompetitionPermit = z.infer<typeof competitionPermitSchema>;

export const COMPETITION_ERROR_CODES = [
  "competition_not_found",
  "competitions_not_permitted",
  "competition_closed",
  "competition_not_open_yet",
  "competition_already_entered",
  "competition_not_closed",
  "competition_already_drawn",
  "competition_jurisdiction_region",
  "god_draw_off",
  "god_draw_already_open",
] as const;
export type CompetitionErrorCode = (typeof COMPETITION_ERROR_CODES)[number];
