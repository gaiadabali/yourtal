"use server";

import * as z from "zod";
import {
  competitionPermitSchema,
  studioCompetitionSchema,
  type CreateCompetition,
  type SetCompetitionPermit,
} from "@yourtal/contracts/competition/competition";
import { apiFetch, type ApiResult } from "@/lib/api/api-fetch";
import { staffCompetitionErrorKey, type StaffCompetitionErrorKey } from "./competition-errors";

export type StaffCompetitionActionResult =
  { readonly ok: true } | { readonly ok: false; readonly errorKey: StaffCompetitionErrorKey };

const settle = (result: ApiResult<unknown>): StaffCompetitionActionResult =>
  result.ok ? { ok: true } : { ok: false, errorKey: staffCompetitionErrorKey(result.error) };

/** `PUT /api/staff/competitions/permits`: admin only (the API refuses anyone else). */
export async function setCompetitionPermitAction(
  body: SetCompetitionPermit,
): Promise<StaffCompetitionActionResult> {
  return settle(
    await apiFetch("/api/staff/competitions/permits", competitionPermitSchema, {
      method: "PUT",
      body,
    }),
  );
}

/** `POST /api/staff/competitions/god-draws`: one GOD draw for one state; admin only. */
export async function createGodDrawAction(
  body: CreateCompetition,
): Promise<StaffCompetitionActionResult> {
  return settle(
    await apiFetch("/api/staff/competitions/god-draws", studioCompetitionSchema, {
      method: "POST",
      body,
    }),
  );
}

/** `POST /api/staff/competitions/:id/draw`: draws a closed GOD draw, once; admin only. */
export async function drawGodDrawAction(
  competitionId: string,
): Promise<StaffCompetitionActionResult> {
  if (!z.uuid().safeParse(competitionId).success) return { ok: false, errorKey: "failed" };
  return settle(
    await apiFetch(
      `/api/staff/competitions/${encodeURIComponent(competitionId)}/draw`,
      studioCompetitionSchema,
      { method: "POST" },
    ),
  );
}
