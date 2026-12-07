import { randomUUID } from "node:crypto";
import { BadRequestException, Inject, Injectable } from "@nestjs/common";
import type { PgBoss } from "pg-boss";
import type {
  CompleteMediaUploadRequest,
  InitiateMediaUploadRequest,
  InitiateMediaUploadResponse,
  MediaAsset,
  MediaReadyCallbackRequest,
  MediaTranscodeJob,
} from "@yourtal/contracts/studio/media";
import {
  MEDIA_TRANSCODE_QUEUE,
  MEDIA_UPLOAD_PART_SIZE_BYTES,
  maxUploadBytesFor,
} from "@yourtal/contracts/studio/media";
import {
  adFormatForContentType,
  extensionForContentType,
} from "@yourtal/contracts/campaign/ad-format";
import {
  completeRawUpload,
  createMediaClient,
  createPresignClient,
  createRawUpload,
  putMediaOutput,
  sidecarCaptionsObjectKey,
} from "@yourtal/media/studio-media";
import { publicMediaUrl } from "@yourtal/media/hls-origin";
import { defineQueue } from "@yourtal/queue/define-queue";
import {
  MEDIA_ASSET_REPOSITORY,
  type MediaAssetRecord,
  type MediaAssetRepository,
} from "./persistence/media-asset.repository";

export const MEDIA_QUEUE_CLIENT = Symbol("MEDIA_QUEUE_CLIENT");

export type MediaServiceError =
  { readonly kind: "not_found" } | { readonly kind: "invalid_state"; readonly reason: string };

function toPublicAsset(record: MediaAssetRecord): MediaAsset {
  // rawObjectKey/uploadId are write-side bookkeeping (schema-drift.test.ts's
  // note on them) -- never handed back to a client.
  const { rawObjectKey: _rawObjectKey, uploadId: _uploadId, ...publicFields } = record;
  return publicFields;
}

@Injectable()
export class MediaService {
  constructor(
    @Inject(MEDIA_ASSET_REPOSITORY) private readonly assets: MediaAssetRepository,
    @Inject(MEDIA_QUEUE_CLIENT) private readonly boss: PgBoss,
  ) {}

  async initiate(
    businessId: string,
    input: InitiateMediaUploadRequest,
  ): Promise<InitiateMediaUploadResponse> {
    // docs/16 Y: the file's real format must be the one the campaign was authored as,
    // and an image or audio file has a smaller limit than a video.
    const format = adFormatForContentType(input.contentType) ?? "video";
    if (input.sizeBytes > maxUploadBytesFor(input.contentType)) {
      throw new BadRequestException({
        code: "file_too_large",
        message: "That file is larger than the limit for its type.",
      });
    }
    const campaignFormat = await this.assets.campaignAdFormat(input.campaignId, businessId);
    if (campaignFormat !== null && campaignFormat !== format) {
      throw new BadRequestException({
        code: "format_mismatch",
        message: `This campaign is a ${campaignFormat} ad; upload a ${campaignFormat} file.`,
      });
    }
    const assetId = randomUUID();
    const client = createMediaClient();
    const presignClient = createPresignClient();
    const partCount = Math.max(1, Math.ceil(input.sizeBytes / MEDIA_UPLOAD_PART_SIZE_BYTES));
    const upload = await createRawUpload(
      client,
      {
        assetId,
        extension: extensionForContentType(input.contentType),
        contentType: input.contentType,
        partCount,
      },
      presignClient,
    );
    client.destroy();
    presignClient.destroy();

    await this.assets.create({
      id: assetId,
      businessId,
      campaignId: input.campaignId,
      contentType: input.contentType,
      format,
      sizeBytes: input.sizeBytes,
      rawObjectKey: upload.key,
      uploadId: upload.uploadId,
      teaserStartSeconds: input.teaserStartSeconds,
    });

    return {
      assetId,
      uploadId: upload.uploadId,
      partSizeBytes: MEDIA_UPLOAD_PART_SIZE_BYTES,
      parts: [...upload.parts],
    };
  }

  async complete(
    businessId: string,
    assetId: string,
    input: CompleteMediaUploadRequest,
  ): Promise<
    | { readonly ok: true; readonly asset: MediaAsset }
    | { readonly ok: false; readonly error: MediaServiceError }
  > {
    const record = await this.assets.findByIdForBusiness(assetId, businessId);
    if (record === null) return { ok: false, error: { kind: "not_found" } };
    // Idempotent: a retried `complete` (network blip after the first call
    // actually succeeded) finds the asset already past "uploading" and
    // replays that success rather than erroring — same reasoning as
    // `ready()`'s own terminal-state check below.
    if (record.status !== "uploading") {
      return { ok: true, asset: toPublicAsset(record) };
    }

    const client = createMediaClient();
    await completeRawUpload(client, {
      key: record.rawObjectKey,
      uploadId: record.uploadId,
      parts: input.parts,
    });
    client.destroy();

    await this.assets.markQueued(assetId);
    // `id: assetId` makes this send idempotent under pg-boss's own primary
    // key: a retried `complete` call (CLAUDE.md's "assume every webhook
    // fires twice") re-sends the identical job id and pg-boss drops the
    // duplicate rather than transcoding twice.
    const job: MediaTranscodeJob = {
      assetId,
      rawObjectKey: record.rawObjectKey,
      teaserStartSeconds: record.teaserStartSeconds,
      format: record.format,
    };
    // Defensive, same reasoning as `/dev/clock`'s `runJob`: the worker's own
    // boot defines every queue it loads, but this send may be the first one
    // to ever happen against a fresh database.
    await defineQueue(this.boss, MEDIA_TRANSCODE_QUEUE);
    const jobId = await this.boss.send(MEDIA_TRANSCODE_QUEUE, job, { id: assetId });
    if (jobId === null) {
      throw new Error(`pg-boss refused to enqueue a job on "${MEDIA_TRANSCODE_QUEUE}"`);
    }
    const updated = await this.assets.findById(assetId);
    return { ok: true, asset: toPublicAsset(updated ?? record) };
  }

  /**
   * 13.9.c: stores a business's .vtt beside the video. It becomes the
   * captions at once only when the video is already transcoded with no
   * subtitle stream of its own; before that, `ready` picks it up.
   */
  async uploadSidecarCaptions(
    businessId: string,
    assetId: string,
    vtt: string,
  ): Promise<
    | { readonly ok: true; readonly asset: MediaAsset }
    | { readonly ok: false; readonly error: MediaServiceError }
  > {
    const record = await this.assets.findByIdForBusiness(assetId, businessId);
    if (record === null) return { ok: false, error: { kind: "not_found" } };
    if (record.status === "failed") {
      return { ok: false, error: { kind: "invalid_state", reason: "the video failed to process" } };
    }
    const client = createMediaClient();
    const key = sidecarCaptionsObjectKey(assetId);
    await putMediaOutput(client, { kind: "captions", key, body: new TextEncoder().encode(vtt) });
    client.destroy();
    const url = publicMediaUrl(key);
    const embedded =
      record.captionsUrl !== null && record.captionsUrl !== record.sidecarCaptionsUrl;
    const useNow = record.status === "ready" && !embedded;
    const updated = await this.assets.setSidecarCaptions(assetId, url, useNow);
    if (useNow) await this.assets.writeCampaignCaptions(record.campaignId, url);
    return { ok: true, asset: toPublicAsset(updated) };
  }

  async get(businessId: string, assetId: string): Promise<MediaAsset | null> {
    const record = await this.assets.findByIdForBusiness(assetId, businessId);
    return record === null ? null : toPublicAsset(record);
  }

  /** `POST /internal/studio/media/:assetId/ready` — the worker's callback (7.2.b). Idempotent. */
  async ready(
    assetId: string,
    input: MediaReadyCallbackRequest,
  ): Promise<{ readonly ok: true } | { readonly ok: false; readonly error: MediaServiceError }> {
    const record = await this.assets.findById(assetId);
    if (record === null) return { ok: false, error: { kind: "not_found" } };

    // Idempotent: a re-delivered "ready" or "failed" for an asset already in
    // that terminal state is a no-op success, not an error (CLAUDE.md's
    // "assume every webhook fires twice").
    if (record.status === "ready" || record.status === "failed") {
      return { ok: true };
    }

    if (input.status === "failed") {
      await this.assets.markFailed(assetId, input.failureReason);
      return { ok: true };
    }

    if (input.status === "ready_static") {
      const facts = {
        format: input.format,
        mediaUrl: input.mediaUrl,
        bytes: input.bytes,
        posterUrl: input.posterUrl,
        posterVariants: input.posterVariants,
        aspect: input.aspect ?? null,
        width: input.width ?? null,
        height: input.height ?? null,
        durationSeconds: input.durationSeconds ?? null,
      } as const;
      const updated = await this.assets.markReadyStatic(assetId, facts);
      await this.assets.writeCampaignStaticMedia(updated.campaignId, facts);
      return { ok: true };
    }

    // 13.9.c: an embedded subtitle track wins; otherwise the business's own .vtt.
    const captionsUrl = input.captionsUrl ?? record.sidecarCaptionsUrl;
    const updated = await this.assets.markReady(assetId, {
      durationSeconds: input.durationSeconds,
      aspect: input.aspect,
      width: input.width,
      height: input.height,
      posterUrl: input.posterUrl,
      posterVariants: input.posterVariants,
      teaserUrl: input.teaserUrl,
      hlsUrl: input.hlsUrl,
      captionsUrl,
      renditionBytes: input.renditionBytes,
    });
    // TASKS.md 7.2.b: "the studio module writes the campaign's media
    // columns" -- never the worker, which only reports what it produced.
    await this.assets.writeCampaignMedia(updated.campaignId, {
      posterUrl: input.posterUrl,
      posterVariants: input.posterVariants,
      teaserUrl: input.teaserUrl,
      hlsUrl: input.hlsUrl,
      captionsUrl,
      // 13.9.b: submit needs these (campaigns_media_required_past_draft).
      aspect: input.aspect,
      width: input.width,
      height: input.height,
      estimatedBytes: input.renditionBytes.v540,
      durationSeconds: input.durationSeconds,
    });
    return { ok: true };
  }
}
