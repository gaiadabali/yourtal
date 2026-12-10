import type { Pool, PoolClient } from "pg";
import type {
  CompetitionJurisdiction,
  CompetitionMode,
  CompetitionPromoter,
  CompetitionState,
} from "@yourtal/contracts/competition/competition";
import type { BusinessFacingMember } from "@yourtal/contracts/avatar/avatar";
import {
  handoverMethodsSchema,
  type HandoverMethod,
} from "@yourtal/contracts/reward/handover-method";

export type Region = "AU" | "ID";
export type Db = Pool | PoolClient;

export interface CompetitionRow {
  readonly id: string;
  readonly businessId: string;
  readonly region: Region;
  readonly jurisdiction: CompetitionJurisdiction;
  readonly promoter: CompetitionPromoter;
  readonly mode: CompetitionMode;
  readonly title: string;
  readonly prizeTitle: string;
  readonly prizeDescription: string;
  readonly prizeValidDays: number;
  readonly prizeHandoverMethods: readonly HandoverMethod[];
  readonly terms: string;
  readonly opensAt: Date;
  readonly closesAt: Date;
  readonly state: CompetitionState;
  readonly seedCommitment: string;
  readonly createdAt: Date;
}

export interface EntryRow {
  readonly id: string;
  readonly competitionId: string;
  readonly userId: string;
  readonly member: BusinessFacingMember;
  readonly enteredAt: Date;
}

export interface DrawRow {
  readonly algorithm: string;
  readonly seed: string;
  readonly entriesDigest: string;
  readonly entryCount: number;
  readonly winnerIndex: number | null;
  readonly winnerEntryId: string | null;
  readonly drawnAt: Date;
}

export interface AuditRow {
  readonly action: string;
  readonly actorKind: string;
  readonly actorRef: string;
  readonly detail: Record<string, unknown>;
  readonly at: Date;
}

export interface NewCompetition {
  readonly businessId: string;
  readonly region: Region;
  readonly jurisdiction: CompetitionJurisdiction;
  /** Absent: the business's own (the column's default). */
  readonly promoter?: CompetitionPromoter;
  readonly mode: CompetitionMode;
  readonly title: string;
  readonly prizeTitle: string;
  readonly prizeDescription: string;
  readonly prizeValidDays: number;
  readonly prizeHandoverMethods: readonly HandoverMethod[];
  readonly terms: string;
  readonly opensAt: Date;
  readonly closesAt: Date;
  readonly seedCommitment: string;
  readonly seedSecret: string;
  readonly createdBy: string;
}

export const COMPETITION_COLUMNS = `id, business_id, region, jurisdiction, promoter, mode, title, prize_title, prize_description,
  prize_valid_days, prize_handover_methods, terms, opens_at, closes_at, state, seed_commitment, created_at`;

export interface RawCompetition {
  id: string;
  business_id: string;
  region: Region;
  jurisdiction: CompetitionJurisdiction;
  promoter: CompetitionPromoter;
  mode: CompetitionMode;
  title: string;
  prize_title: string;
  prize_description: string;
  prize_valid_days: number;
  prize_handover_methods: string[];
  terms: string;
  opens_at: Date;
  closes_at: Date;
  state: CompetitionState;
  seed_commitment: string;
  created_at: Date;
}

export const toCompetition = (r: RawCompetition): CompetitionRow => ({
  id: r.id,
  businessId: r.business_id,
  region: r.region,
  jurisdiction: r.jurisdiction,
  promoter: r.promoter,
  mode: r.mode,
  title: r.title,
  prizeTitle: r.prize_title,
  prizeDescription: r.prize_description,
  prizeValidDays: r.prize_valid_days,
  prizeHandoverMethods: handoverMethodsSchema.catch(["counter"]).parse(r.prize_handover_methods),
  terms: r.terms,
  opensAt: r.opens_at,
  closesAt: r.closes_at,
  state: r.state,
  seedCommitment: r.seed_commitment,
  createdAt: r.created_at,
});

export interface RawEntry {
  id: string;
  competition_id: string;
  user_id: string;
  avatar_name: string;
  avatar_email: string | null;
  avatar_phone: string | null;
  avatar_po_box: string | null;
  entered_at: Date;
}

export const toEntry = (r: RawEntry): EntryRow => ({
  id: r.id,
  competitionId: r.competition_id,
  userId: r.user_id,
  member: {
    avatarName: r.avatar_name,
    avatarEmail: r.avatar_email,
    avatarPhone: r.avatar_phone,
    avatarPoBox: r.avatar_po_box,
  },
  enteredAt: r.entered_at,
});
