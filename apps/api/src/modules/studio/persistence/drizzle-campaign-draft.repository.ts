import type { ParticipationChannel } from "@yourtal/contracts/participation";
import { randomUUID } from "node:crypto";
import { and, asc, eq, sql } from "drizzle-orm";
import type { CampaignChapter } from "@yourtal/contracts/campaign/chapter";
import type { CampaignLifecycleState } from "@yourtal/contracts/campaign/lifecycle";
import {
  campaignChapters,
  campaignRewardConfigs,
  campaigns,
} from "../../campaign/persistence/schema/campaign.table";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type {
  CampaignDraft,
  CampaignDraftRepository,
  CreateCampaignDraftInput,
  SavedRewardConfig,
  UpdateCampaignDraftInput,
} from "./campaign-draft.repository";

/**
 * Verified against a live Postgres (YT-0552 discipline, matching the
 * business module's own repositories). Writes `campaign.campaigns` and
 * `campaign.chapter` -- the tables 7.1's own migrations already granted
 * `yourtal_app` full CRUD on (`campaign/persistence/schema/**` is this
 * area's, per TASKS.md's ownership table); B's viewer-facing
 * `DrizzleCampaignRepository` reads the same tables through its own,
 * differently-shaped assembler.
 */
export class DrizzleCampaignDraftRepository implements CampaignDraftRepository {
  constructor(private readonly db: AppDb) {}

  async create(input: CreateCampaignDraftInput): Promise<CampaignDraft> {
    const [row] = await this.db
      .insert(campaigns)
      .values({
        id: randomUUID(),
        kind: input.kind,
        adFormat: input.adFormat,
        title: input.title,
        merchantId: input.businessId,
        merchantName: input.merchantName,
        synopsis: input.synopsis,
        durationSeconds: input.durationSeconds,
        lifecycleState: "draft",
        businessId: input.businessId,
        region: input.region,
        audience: input.audience,
        contentCategory: input.contentCategory,
        startsAt: new Date(input.startsAt),
        endsAt: new Date(input.endsAt),
        openViewing: input.openViewing,
        teaserStartSeconds: input.teaserStartSeconds,
        declaredInterests: input.declaredInterests,
      })
      .returning();
    if (row === undefined) {
      throw new Error("insert into campaign.campaigns returned no row");
    }
    return toDomain(row, [], null);
  }

  async findById(businessId: string, campaignId: string): Promise<CampaignDraft | null> {
    const [row] = await this.db
      .select()
      .from(campaigns)
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.businessId, businessId)))
      .limit(1);
    if (row === undefined) return null;
    return this.assemble(row);
  }

  async listByBusiness(businessId: string): Promise<readonly CampaignDraft[]> {
    const rows = await this.db.select().from(campaigns).where(eq(campaigns.businessId, businessId));
    return Promise.all(rows.map((row) => this.assemble(row)));
  }

  async findByIdAnyBusiness(campaignId: string): Promise<CampaignDraft | null> {
    const [row] = await this.db
      .select()
      .from(campaigns)
      .where(eq(campaigns.id, campaignId))
      .limit(1);
    if (row === undefined) return null;
    return this.assemble(row);
  }

  async listInReview(): Promise<readonly CampaignDraft[]> {
    const rows = await this.db
      .select()
      .from(campaigns)
      .where(eq(campaigns.lifecycleState, "in_review"));
    return Promise.all(rows.map((row) => this.assemble(row)));
  }

  async update(
    businessId: string,
    campaignId: string,
    patch: UpdateCampaignDraftInput,
  ): Promise<CampaignDraft | null> {
    const { chapters: newChapters, ...columnPatch } = patch;
    const values: Record<string, unknown> = {};
    if (columnPatch.title !== undefined) values["title"] = columnPatch.title;
    if (columnPatch.synopsis !== undefined) values["synopsis"] = columnPatch.synopsis;
    if (columnPatch.durationSeconds !== undefined) {
      values["durationSeconds"] = columnPatch.durationSeconds;
    }
    if (columnPatch.contentCategory !== undefined) {
      values["contentCategory"] = columnPatch.contentCategory;
    }
    if (columnPatch.audience !== undefined) values["audience"] = columnPatch.audience;
    if (columnPatch.startsAt !== undefined) values["startsAt"] = new Date(columnPatch.startsAt);
    if (columnPatch.endsAt !== undefined) values["endsAt"] = new Date(columnPatch.endsAt);
    if (columnPatch.openViewing !== undefined) values["openViewing"] = columnPatch.openViewing;
    if (columnPatch.teaserStartSeconds !== undefined) {
      values["teaserStartSeconds"] = columnPatch.teaserStartSeconds;
    }
    if (columnPatch.posterFrameSeconds !== undefined) {
      values["posterFrameSeconds"] = columnPatch.posterFrameSeconds;
    }
    if (columnPatch.declaredInterests !== undefined) {
      values["declaredInterests"] = columnPatch.declaredInterests;
    }
    if (columnPatch.captionsUrl !== undefined) values["captionsUrl"] = columnPatch.captionsUrl;
    if (columnPatch.altText !== undefined) values["altText"] = columnPatch.altText;
    if (columnPatch.transcript !== undefined) values["transcript"] = columnPatch.transcript;
    if (columnPatch.targetDistricts !== undefined) {
      values["targetDistricts"] = columnPatch.targetDistricts;
    }
    if (columnPatch.targetOccupations !== undefined) {
      values["targetOccupations"] = columnPatch.targetOccupations;
    }
    if (columnPatch.targetSpendCategories !== undefined) {
      values["targetSpendCategories"] = columnPatch.targetSpendCategories;
    }
    if (columnPatch.participationChannel !== undefined) {
      values["participationChannel"] = columnPatch.participationChannel;
    }

    // One transaction, so a rename and its chapter retitle land together or not at all.
    const found = await this.db.transaction(async (tx) => {
      if (columnPatch.title !== undefined && newChapters === undefined) {
        // The whole-video chapter is created with the campaign's title (media
        // upload); keep it in step on a rename. Before the campaign update, so
        // `c.title` is still the old one. A split or hand-edited chapter set is left alone.
        await tx.execute(sql`
          UPDATE campaign.chapter ch SET title = left(${columnPatch.title}, 120)
          FROM campaign.campaigns c
          WHERE c.id = ${campaignId} AND c.business_id = ${businessId} AND ch.campaign_id = c.id
            AND ch.ordinal = 0 AND ch.title = left(c.title, 120)
            AND (SELECT count(*) FROM campaign.chapter x WHERE x.campaign_id = c.id) = 1
        `);
      }

      if (Object.keys(values).length > 0) {
        const updated = await tx
          .update(campaigns)
          .set(values)
          .where(and(eq(campaigns.id, campaignId), eq(campaigns.businessId, businessId)))
          .returning();
        if (updated[0] === undefined) return false;
      }

      if (newChapters !== undefined) {
        await this.replaceChapters(tx, campaignId, newChapters);
      }
      return true;
    });
    if (!found) return null;

    return this.findById(businessId, campaignId);
  }

  async patchRewardMirror(
    businessId: string,
    campaignId: string,
    mirror: {
      readonly rewardPoints: number;
      readonly questionCount: number;
      readonly scoringRule: string;
    },
  ): Promise<CampaignDraft | null> {
    const [row] = await this.db
      .update(campaigns)
      .set({
        rewardPoints: mirror.rewardPoints,
        questionCount: mirror.questionCount,
        scoringRule: mirror.scoringRule,
      })
      .where(and(eq(campaigns.id, campaignId), eq(campaigns.businessId, businessId)))
      .returning();
    if (row === undefined) return null;
    return this.assemble(row);
  }

  async transitionLifecycle(
    businessId: string,
    campaignId: string,
    to: CampaignLifecycleState,
    rejectionReason?: string,
  ): Promise<{ readonly ok: true; readonly draft: CampaignDraft } | { readonly ok: false }> {
    try {
      const values: Record<string, unknown> = { lifecycleState: to };
      if (rejectionReason !== undefined) values["rejectionReason"] = rejectionReason;
      const [row] = await this.db
        .update(campaigns)
        .set(values)
        .where(and(eq(campaigns.id, campaignId), eq(campaigns.businessId, businessId)))
        .returning();
      if (row === undefined) return { ok: false };
      return { ok: true, draft: await this.assemble(row) };
    } catch {
      // The database refused (campaigns_lifecycle_transition, or one of the
      // "required past draft" CHECKs) -- both read as the same refusal to
      // this method's own caller, which already knows WHY it is refusing
      // via its own pre-checks (canTransition, KYB) and asks this only to
      // perform a move it already believes is legal.
      return { ok: false };
    }
  }

  private async assemble(row: typeof campaigns.$inferSelect): Promise<CampaignDraft> {
    const [chapters, rewardConfig] = await Promise.all([
      this.chaptersFor(row.id),
      this.rewardConfigFor(row.id),
    ]);
    return toDomain(row, chapters, rewardConfig);
  }

  /** 14.2: the saved reward and budget, read back so a reopened campaign shows them. */
  private async rewardConfigFor(campaignId: string): Promise<SavedRewardConfig | null> {
    const [config] = await this.db
      .select()
      .from(campaignRewardConfigs)
      .where(eq(campaignRewardConfigs.campaignId, campaignId))
      .limit(1);
    if (config === undefined) return null;
    return {
      allocationId: config.allocationId,
      rewardPointsPerCompletion: config.rewardPointsPerCompletion,
      accuracyBonusPoints: config.accuracyBonusPoints,
      maxPointsForCampaign: config.maxPointsForCampaign,
      dailyCapPoints: config.dailyCapPoints,
    };
  }

  private async chaptersFor(campaignId: string): Promise<CampaignChapter[]> {
    const rows = await this.db
      .select()
      .from(campaignChapters)
      .where(eq(campaignChapters.campaignId, campaignId))
      .orderBy(asc(campaignChapters.ordinal));
    return rows.map((row) => ({
      title: row.title,
      startSeconds: row.startSeconds,
      rewardWeight: Number(row.rewardWeight),
    }));
  }

  private async replaceChapters(
    db: Pick<AppDb, "delete" | "insert">,
    campaignId: string,
    chapters: readonly CampaignChapter[],
  ): Promise<void> {
    await db.delete(campaignChapters).where(eq(campaignChapters.campaignId, campaignId));
    if (chapters.length === 0) return;
    await db.insert(campaignChapters).values(
      chapters.map((chapter, index) => ({
        campaignId,
        ordinal: index,
        title: chapter.title,
        startSeconds: chapter.startSeconds,
        rewardWeight: chapter.rewardWeight.toString(),
      })),
    );
  }
}

function toDomain(
  row: typeof campaigns.$inferSelect,
  chapters: readonly CampaignChapter[],
  rewardConfig: SavedRewardConfig | null,
): CampaignDraft {
  return {
    id: row.id,
    businessId: row.businessId,
    region: row.region as CampaignDraft["region"],
    kind: row.kind as CampaignDraft["kind"],
    adFormat: row.adFormat,
    mediaUrl: row.mediaUrl,
    altText: row.altText,
    transcript: row.transcript,
    imageWidth: row.imageWidth,
    imageHeight: row.imageHeight,
    title: row.title,
    synopsis: row.synopsis,
    durationSeconds: row.durationSeconds,
    contentCategory: row.contentCategory as CampaignDraft["contentCategory"],
    audience: row.audience as CampaignDraft["audience"],
    lifecycleState: row.lifecycleState as CampaignLifecycleState,
    rejectionReason: row.rejectionReason,
    startsAt: row.startsAt.toISOString(),
    endsAt: row.endsAt.toISOString(),
    openViewing: row.openViewing,
    teaserStartSeconds: row.teaserStartSeconds,
    posterFrameSeconds: row.posterFrameSeconds,
    declaredInterests: (row.declaredInterests as string[] | null) ?? [],
    chapters,
    captionsUrl: row.captionsUrl,
    posterUrl: row.posterUrl,
    teaserUrl: row.teaserUrl,
    hlsUrl: row.hlsUrl,
    rewardPoints: row.rewardPoints,
    questionCount: row.questionCount,
    scoringRule: row.scoringRule as CampaignDraft["scoringRule"],
    publishedAt: row.publishedAt === null ? null : row.publishedAt.toISOString(),
    targetDistricts: (row.targetDistricts as string[] | null) ?? [],
    targetOccupations: (row.targetOccupations as string[] | null) ?? [],
    targetSpendCategories: (row.targetSpendCategories as string[] | null) ?? [],
    participationChannel: row.participationChannel as ParticipationChannel,
    rewardConfig,
  };
}
