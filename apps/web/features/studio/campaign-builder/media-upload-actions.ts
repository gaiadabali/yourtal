"use server";

import {
  completeMediaUploadRequestSchema,
  initiateMediaUploadRequestSchema,
  initiateMediaUploadResponseSchema,
  mediaAssetSchema,
} from "@yourtal/contracts/studio/media";
import type {
  CompleteMediaUploadRequest,
  InitiateMediaUploadResponse,
  MediaAsset,
} from "@yourtal/contracts/studio/media";
import { apiFetch } from "@/lib/api/api-fetch";
import type { ApiError } from "@/lib/api/api-fetch";

/** A refusal with the API's own `code` kept, when it has one. */
function failure(error: ApiError): { ok: false; message: string; code?: string } {
  return error.kind === "http"
    ? { ok: false, message: error.message, code: error.code }
    : { ok: false, message: error.message };
}

/** `reason` is set when this file itself refused the request, so the client can word it in the viewer's language. */
export type MediaActionResult<T> =
  | { ok: true; data: T }
  | {
      ok: false;
      message: string;
      reason?: "unsupported_format" | "invalid_request";
      /** The API's own error code (e.g. `file_too_large`, `format_mismatch`), so the client can word it itself. */
      code?: string;
    };

/**
 * Looser than `InitiateMediaUploadRequest` on purpose: `file.type` (the
 * browser's own MIME sniff) is a plain `string`, not the contract's closed
 * `contentType` enum, so the client cannot construct the strict type at
 * all. `initiateMediaUploadRequestSchema.safeParse` below is the real
 * check; an unsupported type fails there with a clear message instead of
 * this function refusing to compile against real browser input.
 */
export interface InitiateMediaUploadInput {
  campaignId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  teaserStartSeconds: number;
}

/**
 * Server Actions wrapping 7.2's real media endpoints (task 7.8.b's real
 * upload). The actual bytes never pass through this server: this only
 * starts and finishes the upload — `campaign-editor-upload.tsx` PUTs each
 * part straight from the browser to the presigned object-store URLs this
 * `initiate` call returns, exactly what a presigned multipart upload is
 * for. Every result is a plain serialisable object (never a thrown
 * exception across the server/client boundary), so the client component
 * can show a real, specific failure instead of a generic Next.js error
 * overlay.
 */
export async function initiateMediaUploadAction(
  businessId: string,
  input: InitiateMediaUploadInput,
): Promise<MediaActionResult<InitiateMediaUploadResponse>> {
  const parsed = initiateMediaUploadRequestSchema.safeParse(input);
  if (!parsed.success) {
    return parsed.error.issues[0]?.path[0] === "contentType"
      ? { ok: false, message: "unsupported_format", reason: "unsupported_format" }
      : { ok: false, message: "invalid_request", reason: "invalid_request" };
  }

  const result = await apiFetch(
    `/api/${businessId}/studio/media/initiate`,
    initiateMediaUploadResponseSchema,
    { method: "POST", body: parsed.data },
  );
  if (!result.ok) return failure(result.error);
  return { ok: true, data: result.data };
}

export async function completeMediaUploadAction(
  businessId: string,
  assetId: string,
  input: CompleteMediaUploadRequest,
): Promise<MediaActionResult<MediaAsset>> {
  const parsed = completeMediaUploadRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, message: "invalid_request", reason: "invalid_request" };

  const result = await apiFetch(
    `/api/${businessId}/studio/media/${assetId}/complete`,
    mediaAssetSchema,
    {
      method: "POST",
      body: parsed.data,
    },
  );
  if (!result.ok) return { ok: false, message: result.error.message };
  return { ok: true, data: result.data };
}

export async function getMediaAssetAction(
  businessId: string,
  assetId: string,
): Promise<MediaActionResult<MediaAsset>> {
  const result = await apiFetch(`/api/${businessId}/studio/media/${assetId}`, mediaAssetSchema);
  if (!result.ok) return { ok: false, message: result.error.message };
  return { ok: true, data: result.data };
}

/** 13.9.c: a sidecar `.vtt` beside the video, used when it has no subtitle stream. */
export async function uploadSidecarCaptionsAction(
  businessId: string,
  assetId: string,
  vtt: string,
): Promise<MediaActionResult<MediaAsset>> {
  const result = await apiFetch(
    `/api/${businessId}/studio/media/${assetId}/captions`,
    mediaAssetSchema,
    { method: "PUT", body: { vtt } },
  );
  if (!result.ok) return { ok: false, message: result.error.message };
  return { ok: true, data: result.data };
}
