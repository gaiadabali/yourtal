"use server";

import * as z from "zod";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiResult } from "@/lib/api/api-fetch";
import { apiInternalUrl } from "@/lib/api/env";
import { readSessionToken } from "@/lib/api/session-cookies";
import { audienceEstimateSchema, codeBatchSchema } from "@yourtal/contracts/profile/api";
import type { AudienceEstimate, CodeBatch } from "@yourtal/contracts/profile/api";
import type { BroadcastMedium, CodeKind } from "@yourtal/contracts/participation";

/**
 * Studio's reach into the profile-level and participation-code endpoints. The audience estimate
 * and the code panel both read through here so the session token never reaches the browser.
 */

export interface AudienceQuery {
  occupations: readonly string[];
  spend: readonly string[];
  districts: readonly string[];
}

/** `GET .../studio/audience-estimate`: a count of members, or "below the floor" with no count at all. */
export async function fetchAudienceEstimateAction(
  businessId: string,
  query: AudienceQuery,
): Promise<ApiResult<AudienceEstimate>> {
  const params = new URLSearchParams();
  if (query.occupations.length > 0) params.set("occupations", query.occupations.join(","));
  if (query.spend.length > 0) params.set("spend", query.spend.join(","));
  if (query.districts.length > 0) params.set("districts", query.districts.join(","));
  const qs = params.toString();
  return apiFetch(
    `/api/${encodeURIComponent(businessId)}/studio/audience-estimate${qs === "" ? "" : `?${qs}`}`,
    audienceEstimateSchema,
  );
}

const batchesSchema = z.object({ batches: z.array(codeBatchSchema) });

const codesPath = (businessId: string, campaignId: string) =>
  `/api/${encodeURIComponent(businessId)}/studio/campaigns/${encodeURIComponent(campaignId)}/participation-codes`;

export async function listCodeBatchesAction(
  businessId: string,
  campaignId: string,
): Promise<ApiResult<{ batches: CodeBatch[] }>> {
  return apiFetch(codesPath(businessId, campaignId), batchesSchema);
}

export interface NewCodeBatch {
  channel: string;
  kind: CodeKind;
  count: number;
  label: string;
  /** Only with the `broadcast_response` channel. */
  medium?: BroadcastMedium;
}

export async function createCodeBatchAction(
  businessId: string,
  campaignId: string,
  batch: NewCodeBatch,
  idempotencyKey: string,
): Promise<ApiResult<CodeBatch>> {
  return apiFetch(codesPath(businessId, campaignId), codeBatchSchema, {
    method: "POST",
    headers: { "idempotency-key": idempotencyKey },
    body: batch,
  });
}

export type ExportCodesResult =
  { ok: true; csv: string; filename: string } | { ok: false; code: "already_exported" | "generic" };

/**
 * `POST .../participation-codes/{batchId}/export`: the CSV comes back once. The API sends text,
 * not JSON, so this reads it raw; a second export is refused with 409 `already_exported`.
 */
export async function exportCodeBatchAction(
  businessId: string,
  campaignId: string,
  batchId: string,
): Promise<ExportCodesResult> {
  const token = await readSessionToken();
  if (token === null) return { ok: false, code: "generic" };
  let response: Response;
  try {
    response = await fetch(
      `${apiInternalUrl()}${codesPath(businessId, campaignId)}/${encodeURIComponent(batchId)}/export`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, accept: "text/csv" },
        cache: "no-store",
      },
    );
  } catch {
    return { ok: false, code: "generic" };
  }
  if (response.status === 409) return { ok: false, code: "already_exported" };
  if (!response.ok) return { ok: false, code: "generic" };
  return {
    ok: true,
    csv: await response.text(),
    filename: `participation-codes-${batchId.slice(0, 8)}.csv`,
  };
}
