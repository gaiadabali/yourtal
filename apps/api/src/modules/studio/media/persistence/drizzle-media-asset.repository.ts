import { and, eq, sql } from "drizzle-orm";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import type { PosterVariant } from "@yourtal/contracts/campaign/poster-variant";
import type { StudioMediaDb } from "./drizzle-client";
import { mediaAssets } from "./schema/media-asset.table";
import type {
  CreateMediaAssetInput,
  MarkReadyInput,
  MarkReadyStaticInput,
  MediaAssetRecord,
  MediaAssetRepository,
} from "./media-asset.repository";

export class DrizzleMediaAssetRepository implements MediaAssetRepository {
  constructor(private readonly db: StudioMediaDb) {}

  async create(input: CreateMediaAssetInput): Promise<MediaAssetRecord> {
    const [row] = await this.db
      .insert(mediaAssets)
      .values({
        id: input.id,
        businessId: input.businessId,
        campaignId: input.campaignId,
        status: "uploading",
        contentType: input.contentType,
        format: input.format ?? "video",
        sizeBytes: input.sizeBytes,
        rawObjectKey: input.rawObjectKey,
        uploadId: input.uploadId,
        teaserStartSeconds: input.teaserStartSeconds,
      })
      .returning();
    if (row === undefined) throw new Error("insert into media_assets returned no row");
    return toDomain(row);
  }

  async findById(assetId: string): Promise<MediaAssetRecord | null> {
    const [row] = await this.db.select().from(mediaAssets).where(eq(mediaAssets.id, assetId));
    return row === undefined ? null : toDomain(row);
  }

  async findByIdForBusiness(assetId: string, businessId: string): Promise<MediaAssetRecord | null> {
    const [row] = await this.db
      .select()
      .from(mediaAssets)
      .where(and(eq(mediaAssets.id, assetId), eq(mediaAssets.businessId, businessId)));
    return row === undefined ? null : toDomain(row);
  }

  async markQueued(assetId: string): Promise<void> {
    await this.db
      .update(mediaAssets)
      .set({ status: "queued", updatedAt: new Date() })
      .where(eq(mediaAssets.id, assetId));
  }

  async setSidecarCaptions(
    assetId: string,
    url: string,
    useNow: boolean,
  ): Promise<MediaAssetRecord> {
    const [row] = await this.db
      .update(mediaAssets)
      .set({
        sidecarCaptionsUrl: url,
        ...(useNow ? { captionsUrl: url } : {}),
        updatedAt: new Date(),
      })
      .where(eq(mediaAssets.id, assetId))
      .returning();
    if (row === undefined) throw new Error(`no media_assets row for ${assetId}`);
    return toDomain(row);
  }

  async writeCampaignCaptions(campaignId: string, captionsUrl: string): Promise<void> {
    await this.db.execute(
      sql`UPDATE campaign.campaigns SET captions_url = ${captionsUrl} WHERE id = ${campaignId}`,
    );
  }

  async markReady(assetId: string, input: MarkReadyInput): Promise<MediaAssetRecord> {
    const [row] = await this.db
      .update(mediaAssets)
      .set({
        status: "ready",
        durationSeconds: input.durationSeconds,
        aspect: input.aspect,
        width: input.width ?? null,
        height: input.height ?? null,
        posterUrl: input.posterUrl,
        posterVariants: [...input.posterVariants],
        teaserUrl: input.teaserUrl,
        hlsUrl: input.hlsUrl,
        captionsUrl: input.captionsUrl,
        renditionBytes: input.renditionBytes,
        updatedAt: new Date(),
      })
      .where(eq(mediaAssets.id, assetId))
      .returning();
    if (row === undefined) throw new Error(`no media_assets row for ${assetId}`);
    return toDomain(row);
  }

  async campaignAdFormat(campaignId: string, businessId: string): Promise<AdFormat | null> {
    const result = await this.db.execute<{ ad_format: AdFormat }>(sql`
      SELECT ad_format FROM campaign.campaigns
       WHERE id = ${campaignId} AND business_id = ${businessId}
    `);
    return result.rows[0]?.ad_format ?? null;
  }

  async markReadyStatic(assetId: string, input: MarkReadyStaticInput): Promise<MediaAssetRecord> {
    const [row] = await this.db
      .update(mediaAssets)
      .set({
        status: "ready",
        mediaUrl: input.mediaUrl,
        aspect: input.aspect,
        imageWidth: input.width,
        imageHeight: input.height,
        durationSeconds: input.durationSeconds,
        posterUrl: input.posterUrl,
        posterVariants: [...input.posterVariants],
        updatedAt: new Date(),
      })
      .where(eq(mediaAssets.id, assetId))
      .returning();
    if (row === undefined) throw new Error(`no media_assets row for ${assetId}`);
    return toDomain(row);
  }

  async writeCampaignStaticMedia(campaignId: string, media: MarkReadyStaticInput): Promise<void> {
    // A few KB must not round to 0.00 MB: the campaign contract wants a positive number.
    const megabytes = Math.max(0.01, media.bytes / (1024 * 1024)).toFixed(2);
    await this.db.execute(sql`
      UPDATE campaign.campaigns
      SET poster_url = ${media.posterUrl},
          poster_variants = ${JSON.stringify(media.posterVariants)}::jsonb,
          media_url = ${media.mediaUrl},
          aspect = ${media.aspect},
          image_width = ${media.width},
          image_height = ${media.height},
          estimated_bytes = ${media.bytes},
          estimated_data_mb = ${megabytes}
      WHERE id = ${campaignId}
    `);
    // Audio runs for its real length; an image keeps the minimum view time its author set.
    if (media.format === "audio" && media.durationSeconds !== null) {
      await this.db.execute(sql`
        UPDATE campaign.campaigns SET duration_seconds = ${media.durationSeconds}
        WHERE id = ${campaignId}
      `);
    }
    // campaignSchema wants a long_form campaign to have one chapter, as for video.
    await this.db.execute(sql`
      INSERT INTO campaign.chapter (campaign_id, ordinal, title, start_seconds, reward_weight)
      SELECT c.id, 0, left(c.title, 120), 0, 1 FROM campaign.campaigns c
      WHERE c.id = ${campaignId} AND c.kind = 'long_form'
        AND NOT EXISTS (SELECT 1 FROM campaign.chapter ch WHERE ch.campaign_id = c.id)
    `);
  }

  async markFailed(assetId: string, failureReason: string): Promise<MediaAssetRecord> {
    const [row] = await this.db
      .update(mediaAssets)
      .set({ status: "failed", failureReason, updatedAt: new Date() })
      .where(eq(mediaAssets.id, assetId))
      .returning();
    if (row === undefined) throw new Error(`no media_assets row for ${assetId}`);
    return toDomain(row);
  }

  async writeCampaignMedia(
    campaignId: string,
    media: {
      posterUrl: string;
      posterVariants: readonly PosterVariant[];
      teaserUrl: string;
      hlsUrl: string;
      captionsUrl: string | null;
      aspect: string;
      width?: number | undefined;
      height?: number | undefined;
      /** The 540p rendition: what a viewer on the default quality downloads. */
      estimatedBytes: number;
      /** The video's real length; a long-form campaign takes it (13.3.b). */
      durationSeconds: number;
    },
  ): Promise<void> {
    await this.db.execute(sql`
      UPDATE campaign.campaigns
      SET poster_url = ${media.posterUrl},
          poster_variants = ${JSON.stringify(media.posterVariants)}::jsonb,
          teaser_url = ${media.teaserUrl},
          hls_url = ${media.hlsUrl},
          captions_url = ${media.captionsUrl},
          aspect = ${media.aspect},
          video_width = ${media.width ?? null},
          video_height = ${media.height ?? null},
          estimated_bytes = ${media.estimatedBytes},
          estimated_data_mb = ${(media.estimatedBytes / (1024 * 1024)).toFixed(2)}
      WHERE id = ${campaignId}
    `);
    // 13.3.b: a long-form campaign runs for its video's real length, and has at
    // least one chapter (campaignSchema refuses one without, so a chapterless
    // campaign went live and was invisible). Authors may split it later.
    await this.db.execute(sql`
      UPDATE campaign.campaigns SET duration_seconds = ${media.durationSeconds}
      WHERE id = ${campaignId} AND kind = 'long_form'
    `);
    await this.db.execute(sql`
      INSERT INTO campaign.chapter (campaign_id, ordinal, title, start_seconds, reward_weight)
      SELECT c.id, 0, left(c.title, 120), 0, 1 FROM campaign.campaigns c
      WHERE c.id = ${campaignId} AND c.kind = 'long_form'
        AND NOT EXISTS (SELECT 1 FROM campaign.chapter ch WHERE ch.campaign_id = c.id)
    `);
    // The player resolves the video from here (campaignSchema's videoSource).
    await this.db.execute(sql`
      INSERT INTO campaign.video_source (campaign_id, kind, manifest_url)
      VALUES (${campaignId}, 'hls', ${media.hlsUrl})
      ON CONFLICT (campaign_id) DO UPDATE SET manifest_url = EXCLUDED.manifest_url
    `);
  }
}

function toDomain(row: typeof mediaAssets.$inferSelect): MediaAssetRecord {
  return {
    id: row.id,
    businessId: row.businessId,
    campaignId: row.campaignId,
    status: row.status,
    format: row.format,
    contentType: row.contentType,
    sizeBytes: row.sizeBytes,
    teaserStartSeconds: row.teaserStartSeconds,
    durationSeconds: row.durationSeconds,
    aspect: row.aspect,
    mediaUrl: row.mediaUrl,
    imageWidth: row.imageWidth,
    imageHeight: row.imageHeight,
    width: row.width,
    height: row.height,
    posterUrl: row.posterUrl,
    teaserUrl: row.teaserUrl,
    hlsUrl: row.hlsUrl,
    captionsUrl: row.captionsUrl,
    sidecarCaptionsUrl: row.sidecarCaptionsUrl,
    renditionBytes: row.renditionBytes,
    failureReason: row.failureReason,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
    rawObjectKey: row.rawObjectKey,
    uploadId: row.uploadId,
  };
}
