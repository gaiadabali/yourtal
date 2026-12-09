import type {
  BusinessCompetitionEntry,
  CompetitionDraw,
  MemberCompetition,
  StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import type { CompetitionRow, DrawRow, EntryRow } from "./competition.store";

export const toDraw = (draw: DrawRow): CompetitionDraw => ({
  algorithm: draw.algorithm,
  seed: draw.seed,
  entriesDigest: draw.entriesDigest,
  entryCount: draw.entryCount,
  winnerIndex: draw.winnerIndex,
  drawnAt: draw.drawnAt.toISOString(),
});

/** The avatar only: what businessFacingMemberSchema allows, plus how to reach it. */
export const toBusinessEntry = (entry: EntryRow): BusinessCompetitionEntry => ({
  entryId: entry.id,
  avatarName: entry.member.avatarName,
  avatarEmail: entry.member.avatarEmail,
  avatarPhone: entry.member.avatarPhone,
  avatarPoBox: entry.member.avatarPoBox,
  contactVia:
    entry.member.avatarPhone !== null || entry.member.avatarPoBox !== null
      ? "avatar_contacts"
      : "avatar_email",
  enteredAt: entry.enteredAt.toISOString(),
});

export function toStudioCompetition(
  row: CompetitionRow,
  entryCount: number,
  draw: DrawRow | null,
  winner: EntryRow | null,
): StudioCompetition {
  return {
    competitionId: row.id,
    region: row.region,
    jurisdiction: row.jurisdiction,
    promoter: row.promoter,
    mode: row.mode,
    title: row.title,
    prizeTitle: row.prizeTitle,
    prizeDescription: row.prizeDescription,
    prizeValidDays: row.prizeValidDays,
    prizeHandoverMethods: [...row.prizeHandoverMethods],
    terms: row.terms,
    opensAt: row.opensAt.toISOString(),
    closesAt: row.closesAt.toISOString(),
    state: row.state,
    seedCommitment: row.seedCommitment,
    entryCount: draw?.entryCount ?? entryCount,
    draw: draw === null ? null : toDraw(draw),
    winner: winner === null ? null : toBusinessEntry(winner),
  };
}

export function toMemberCompetition(
  row: CompetitionRow,
  businessName: string,
  entry: EntryRow | null,
  draw: DrawRow | null,
): MemberCompetition {
  return {
    competitionId: row.id,
    businessName,
    region: row.region,
    promoter: row.promoter,
    mode: row.mode,
    title: row.title,
    prizeTitle: row.prizeTitle,
    prizeDescription: row.prizeDescription,
    terms: row.terms,
    opensAt: row.opensAt.toISOString(),
    closesAt: row.closesAt.toISOString(),
    state: row.state,
    seedCommitment: row.seedCommitment,
    entered: entry !== null,
    enteredAt: entry?.enteredAt.toISOString() ?? null,
    won: draw === null ? null : entry !== null && draw.winnerEntryId === entry.id,
    draw: draw === null ? null : toDraw(draw),
  };
}
