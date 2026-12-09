import "server-only";
import { forbidden } from "next/navigation";
import {
  competitionAuditSchema,
  type CompetitionAudit,
} from "@yourtal/contracts/competition/competition";
import {
  staffCompetitionListSchema,
  type StaffCompetitionList,
} from "@yourtal/contracts/competition/god-draw";
import { apiFetch } from "@/lib/api/api-fetch";

/** `GET /api/staff/competitions`: admin and ops read; any other role gets a real 403, not a 500. */
export async function listStaffCompetitions(): Promise<StaffCompetitionList> {
  const result = await apiFetch("/api/staff/competitions", staffCompetitionListSchema);
  if (result.ok) return result.data;
  if (result.error.kind === "http" && result.error.status === 403) forbidden();
  throw new Error(`Could not load competitions: ${result.error.message}`);
}

/** `GET /api/staff/competitions/:id/audit`. `null` when the competition does not exist. */
export async function getStaffCompetitionAudit(
  competitionId: string,
): Promise<CompetitionAudit | null> {
  const result = await apiFetch(
    `/api/staff/competitions/${encodeURIComponent(competitionId)}/audit`,
    competitionAuditSchema,
  );
  if (result.ok) return result.data;
  if (result.error.kind === "http") {
    if (result.error.status === 404) return null;
    if (result.error.status === 403) forbidden();
  }
  throw new Error(`Could not load the competition audit: ${result.error.message}`);
}
