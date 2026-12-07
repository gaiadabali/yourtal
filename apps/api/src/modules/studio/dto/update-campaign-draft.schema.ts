import { PARTICIPATION_CHANNELS } from "@yourtal/contracts/participation";
import { profileTargetsSchema } from "@yourtal/contracts/profile/api";
import { interestTagsSchema } from "@yourtal/contracts/interest/tags";
import { z } from "zod";
import { createZodDto } from "nestjs-zod";
import { audienceSchema } from "@yourtal/contracts/campaign";
import { AUDIO_LIMITS, IMAGE_LIMITS } from "@yourtal/contracts/campaign/ad-format";
import { campaignChapterSchema } from "@yourtal/contracts/campaign/chapter";
import { contentCategorySchema } from "@yourtal/jurisdiction/content-category";
import {
  MAX_TARGET_DISTRICTS,
  cleanTargetDistricts,
  normaliseDistrict,
} from "@yourtal/contracts/campaign/target-districts";

/** TASKS.md 7.3.a: a patch. Every field optional; `chapters`/`declaredInterests` replace the whole set when present. */
export const updateCampaignDraftSchema = z.object({
  title: z.string().min(1).max(140).optional(),
  /** May be emptied while drafting; submitting for review requires one. */
  synopsis: z.string().max(500).optional(),
  durationSeconds: z
    .number()
    .int()
    .positive()
    .max(3 * 60 * 60)
    .optional(),
  contentCategory: contentCategorySchema.optional(),
  audience: audienceSchema.optional(),
  startsAt: z.iso.datetime({ offset: true }).optional(),
  endsAt: z.iso.datetime({ offset: true }).optional(),
  openViewing: z.boolean().optional(),
  teaserStartSeconds: z.number().int().min(0).optional(),
  posterFrameSeconds: z.number().int().min(0).nullable().optional(),
  declaredInterests: interestTagsSchema.optional(),
  chapters: z.array(campaignChapterSchema).optional(),
  captionsUrl: z.url().nullable().optional(),
  /** docs/16 Y: an image's alt text and an audio ad's transcript; each is required before review for its format. */
  altText: z.string().max(IMAGE_LIMITS.altTextMax).nullable().optional(),
  transcript: z.string().max(AUDIO_LIMITS.transcriptMax).nullable().optional(),
  /**
   * 14.2, F116: replaces the whole set of postcodes; de-duplicated. Empty is
   * every district. The shape is checked here, and that each is on the
   * campaign's own region's list by `updateCampaignDraft`.
   */
  targetDistricts: z
    .array(
      z
        .string()
        .transform(normaliseDistrict)
        .pipe(z.string().regex(/^[0-9]{4,5}$/)),
    )
    .max(MAX_TARGET_DISTRICTS)
    .transform(cleanTargetDistricts)
    .optional(),
  /** Owner 2026-12-07: hand-pick by broad occupation and spending category; replaces the set. */
  targetOccupations: profileTargetsSchema.shape.targetOccupations
    .transform((codes) => [...new Set(codes)])
    .optional(),
  targetSpendCategories: profileTargetsSchema.shape.targetSpendCategories
    .transform((codes) => [...new Set(codes)])
    .optional(),
  participationChannel: z.enum(PARTICIPATION_CHANNELS).optional(),
});

export type UpdateCampaignDraftRequest = z.infer<typeof updateCampaignDraftSchema>;

export class UpdateCampaignDraftDto extends createZodDto(updateCampaignDraftSchema) {}
