import * as z from "zod";
import { pointsSchema } from "../money/money";
import { REPORT_FORMATS } from "../campaign/ad-format";
import { BROADCAST_MEDIA, PARTICIPATION_CHANNELS } from "../participation/participation";

/**
 * docs/16 Y: the format dimension, on every report. A Short is reported apart
 * from a long video. Optional on the wire so an older server still parses.
 */
export const reportFormatSchema = z.enum(REPORT_FORMATS);

/**
 * 7.6.a: a business's own per-campaign report -- aggregates only, never a
 * per-user row (red line 10). `suppressed: true` when the underlying
 * population is below the F12 cohort floor (10) -- the Reports
 * zone's entire reason to exist as a SEPARATE surface from the ledger's own
 * per-grant rows.
 *
 * 11.2.d: open views (Open Viewing, anonymous, unauthenticated —
 * `watch.open_view_session`, from 11.2.b) are their OWN metric,
 * independently suppressed below the SAME F12 cohort floor as everything
 * else here, and NEVER summed with `rewardedViews` — the two come from
 * disjoint populations (one claimable, one never claimable) with different
 * denominators, and folding them would answer no question a business
 * actually asked. `openViews` is `null` exactly when this campaign's own
 * open-view count has not itself cleared the floor — independent of
 * whether the rest of the report is `suppressed`, since a campaign can
 * clear one population's floor without the other's.
 */
/**
 * WP5-T5, behind CHANNEL_BREAKDOWN: "channels in this plan". One row per code-batch channel the
 * campaign has, `broadcast_response` split by `medium` (`tv`, `radio`, or `null` when the batch
 * did not say). `redemptions` counts entries that were not voided and is `null` below the F12
 * cohort floor, so a small channel is hidden rather than shown as a number. The field is absent
 * when the flag is off. Its population (code redemptions) is not the watch-session one, so it
 * carries its own floor and also appears on a suppressed report.
 */
export const channelBreakdownRowSchema = z.object({
  channel: z.enum(PARTICIPATION_CHANNELS),
  medium: z.enum(BROADCAST_MEDIA).nullable(),
  redemptions: z.number().int().min(0).nullable(),
});
export type ChannelBreakdownRow = z.infer<typeof channelBreakdownRowSchema>;

export const campaignReportSuppressedSchema = z.object({
  campaignId: z.uuid(),
  format: reportFormatSchema.optional(),
  /** Owner 2026-12-07: the channel participation came through (`online` or a code channel). */
  channel: z.enum(PARTICIPATION_CHANNELS).optional(),
  suppressed: z.literal(true),
  /** The floor this campaign needed to clear (10). */
  floor: z.number().int().positive(),
  /** `null` below the floor; see this file's header. Present even when the rest of the report is suppressed. */
  openViews: z.number().int().min(0).nullable(),
  channelBreakdown: z.array(channelBreakdownRowSchema).optional(),
});
export type CampaignReportSuppressed = z.infer<typeof campaignReportSuppressedSchema>;

const ratioSchema = z.number().min(0).max(1).nullable();

/**
 * One question position in the first-attempt funnel. Every number is `null`
 * when its population is under the cohort floor (10). `reached`
 * hides a whole row; `attempted`, `correct` and the time hide together when
 * fewer than the floor answered. A lone hidden cell also hides the
 * next-smallest, so a shown total cannot give it back.
 */
export const questionFunnelRowSchema = z.object({
  /** 0-based question position. */
  position: z.number().int().min(0),
  /** People who were shown this question on their first attempt. */
  reached: z.number().int().min(0).nullable(),
  /** People who answered in time. */
  attempted: z.number().int().min(0).nullable(),
  correct: z.number().int().min(0).nullable(),
  averageTimeToAnswerMs: z.number().min(0).nullable(),
});
export type QuestionFunnelRow = z.infer<typeof questionFunnelRowSchema>;

/**
 * The retry-aware headline numbers. All `null` below the floor, and the
 * retry numbers are also `null` while a retry group (or its complement) is a
 * handful of people, so the difference cannot point at them.
 */
export const attemptMetricsSchema = z.object({
  /** Share of first-attempt answers that were right: SUM(correct) / SUM(asked) over attempt 1. The headline. */
  firstAttemptAccuracy: ratioSchema,
  /** Average over people of their best attempt's correct / asked. */
  bestAttemptAccuracy: ratioSchema,
  /** Average attempts per person, the first included (1 means nobody retried). */
  attemptsPerPerson: z.number().min(1).nullable(),
  /** Share of people with at least one retry. */
  retriedShare: ratioSchema,
});
export type AttemptMetrics = z.infer<typeof attemptMetricsSchema>;

export const campaignReportSchema = attemptMetricsSchema.extend({
  campaignId: z.uuid(),
  format: reportFormatSchema.optional(),
  channel: z.enum(PARTICIPATION_CHANNELS).optional(),
  suppressed: z.literal(false),
  /** Sessions on this campaign's own reward track -- never summed with open (anonymous) views. */
  rewardedViews: z.number().int().min(0),
  completions: z.number().int().min(0),
  completionRate: z.number().min(0).max(1),
  /** Average of (completedAt - startedAt) over completed sessions, in seconds. `null` with no completions yet. */
  averageWatchTimeSeconds: z.number().min(0).nullable(),
  /**
   * SUM(times_correct) / SUM(times_asked) across this campaign's questions.
   * `null` if none have been asked yet. Kept for compatibility; those
   * counters are first-attempt only, so it matches `firstAttemptAccuracy`,
   * which is the headline.
   */
  questionAccuracy: z.number().min(0).max(1).nullable(),
  /** First-attempt funnel per question position, in position order. */
  questionFunnel: z.array(questionFunnelRowSchema),
  pointsSpent: pointsSchema,
  /** docs/23 §1.0b: "your points bought N views and M of your own vouchers were redeemed." */
  merchantVouchersRedeemed: z.number().int().min(0),
  /** `null` below the floor; see this file's header. */
  openViews: z.number().int().min(0).nullable(),
  channelBreakdown: z.array(channelBreakdownRowSchema).optional(),
});
export type CampaignReport = z.infer<typeof campaignReportSchema>;

export const campaignReportResultSchema = z.discriminatedUnion("suppressed", [
  campaignReportSchema,
  campaignReportSuppressedSchema,
]);
export type CampaignReportResult = z.infer<typeof campaignReportResultSchema>;

/**
 * `GET .../studio/reports/brand`: the same retry-aware numbers rolled up over
 * all of a business's campaigns. A campaign joins only if its own people
 * clear its own floor (10), so a small campaign cannot be worked out
 * from the roll-up. A person in two campaigns counts once in each.
 */
export const brandFormatRowSchema = attemptMetricsSchema.extend({
  format: reportFormatSchema,
  /** Campaigns of this format that cleared their floor. */
  campaigns: z.number().int().min(1),
  participants: z.number().int().min(1),
});
export type BrandFormatRow = z.infer<typeof brandFormatRowSchema>;

export const brandReportSchema = z.discriminatedUnion("suppressed", [
  attemptMetricsSchema.extend({
    suppressed: z.literal(false),
    /** Campaigns that cleared their floor and are in the roll-up. */
    campaigns: z.number().int().min(1),
    /** People counted once per included campaign. */
    participants: z.number().int().min(1),
    /** The same numbers split by format; only formats with an included campaign appear. */
    byFormat: z.array(brandFormatRowSchema).optional(),
  }),
  z.object({
    suppressed: z.literal(true),
    /** The cohort floor (10). */
    floor: z.number().int().positive(),
  }),
]);
export type BrandReport = z.infer<typeof brandReportSchema>;
