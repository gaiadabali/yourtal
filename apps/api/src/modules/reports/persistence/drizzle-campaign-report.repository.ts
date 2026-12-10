import type { ParticipationChannel } from "@yourtal/contracts/participation";
import { sql } from "drizzle-orm";
import { audienceSchema } from "@yourtal/contracts/audience/audience";
import {
  reportFormatOf,
  type AdFormat,
  type ReportFormat,
} from "@yourtal/contracts/campaign/ad-format";
import type { Audience } from "@yourtal/contracts/audience/audience";
import type { BrandCampaignAggregates } from "../brand-roll-up";
import type { ChannelRedemptionCount } from "../channel-breakdown";
import type { AttemptAggregates, FunnelPositionStat } from "../quiz-metrics";
import type { AppDb } from "../../../shared/persistence/drizzle-client";
import type {
  CampaignReportRepository,
  QuestionAggregates,
  ReportedCampaign,
  SessionAggregates,
} from "./campaign-report.repository";

/**
 * Raw `sql` throughout, deliberately not the campaign/watch modules' own
 * Drizzle table objects: 7.3 (campaign authoring) is being built
 * concurrently in a sibling worktree and is likely to add its own table
 * definitions for `campaign.question` any moment. A raw query against a
 * column name is exactly as correct as a typed one and creates no shared
 * file for two sessions to collide on.
 */
export class DrizzleCampaignReportRepository implements CampaignReportRepository {
  constructor(private readonly db: AppDb) {}

  async findOwnedCampaign(
    businessId: string,
    campaignId: string,
  ): Promise<ReportedCampaign | null> {
    const result = await this.db.execute<{
      audience: string;
      ad_format: AdFormat;
      kind: string;
      channel: ParticipationChannel;
    }>(sql`
      SELECT audience, ad_format, kind, participation_channel AS channel FROM campaign.campaigns
       WHERE id = ${campaignId} AND business_id = ${businessId}
    `);
    const row = result.rows[0];
    if (row === undefined) return null;
    return {
      campaignId,
      audience: audienceSchema.parse(row.audience),
      format: reportFormatOf(row.ad_format, row.kind === "quick" ? "quick" : "long_form"),
      channel: row.channel,
    };
  }

  async sessionAggregates(campaignId: string): Promise<SessionAggregates> {
    const result = await this.db.execute<{
      rewarded_views: string;
      completions: string;
      average_watch_seconds: string | null;
    }>(sql`
      SELECT
        count(*) AS rewarded_views,
        count(*) FILTER (WHERE completed_at IS NOT NULL) AS completions,
        avg(EXTRACT(epoch FROM (completed_at - started_at)))
          FILTER (WHERE completed_at IS NOT NULL) AS average_watch_seconds
        FROM watch.session
       WHERE campaign_id = ${campaignId}
    `);
    const row = result.rows[0];
    return {
      rewardedViews: Number(row?.rewarded_views ?? 0),
      completions: Number(row?.completions ?? 0),
      averageWatchTimeSeconds:
        row?.average_watch_seconds === null || row?.average_watch_seconds === undefined
          ? null
          : Number(row.average_watch_seconds),
    };
  }

  async openViewCount(campaignId: string): Promise<number> {
    const result = await this.db.execute<{ open_views: string }>(sql`
      SELECT count(*) AS open_views
        FROM watch.open_view_session
       WHERE campaign_id = ${campaignId}
    `);
    return Number(result.rows[0]?.open_views ?? 0);
  }

  async questionAggregates(campaignId: string): Promise<QuestionAggregates | null> {
    const result = await this.db.execute<{ times_asked: string; times_correct: string }>(sql`
      SELECT COALESCE(SUM(times_asked), 0) AS times_asked,
             COALESCE(SUM(times_correct), 0) AS times_correct
        FROM campaign.question
       WHERE campaign_id = ${campaignId}
    `);
    const row = result.rows[0];
    const timesAsked = Number(row?.times_asked ?? 0);
    if (timesAsked === 0) return null;
    return { timesAsked, timesCorrect: Number(row?.times_correct ?? 0) };
  }

  async channelRedemptionCounts(campaignId: string): Promise<ChannelRedemptionCount[]> {
    const result = await this.db.execute<{
      channel: ParticipationChannel;
      medium: ChannelRedemptionCount["medium"];
      redemptions: string;
    }>(sql`
      SELECT b.channel, b.medium, count(r.id) FILTER (WHERE r.state <> 'voided') AS redemptions
        FROM campaign.participation_code_batch b
        LEFT JOIN campaign.participation_code c ON c.batch_id = b.id
        LEFT JOIN campaign.participation_redemption r ON r.code_id = c.id
       WHERE b.campaign_id = ${campaignId}
       GROUP BY b.channel, b.medium
       ORDER BY b.channel, b.medium NULLS LAST
    `);
    return result.rows.map((row) => ({
      channel: row.channel,
      medium: row.medium,
      redemptions: Number(row.redemptions),
    }));
  }

  async attemptAggregates(campaignId: string): Promise<AttemptAggregates> {
    const rows = await this.attemptRows(sql`a.campaign_id = ${campaignId}`);
    return rows[0]?.aggregates ?? EMPTY_AGGREGATES;
  }

  async brandAttemptAggregates(businessId: string): Promise<BrandCampaignAggregates[]> {
    return (
      await this.attemptRows(
        sql`a.campaign_id IN (SELECT id FROM campaign.campaigns WHERE business_id = ${businessId})`,
      )
    ).map(({ audience, format, aggregates }) => ({ audience, format, aggregates }));
  }

  async questionPositionStats(campaignId: string): Promise<FunnelPositionStat[]> {
    const result = await this.db.execute<{
      position: number;
      reached: string;
      attempted: string;
      correct: string;
      latency_ms_sum: string;
    }>(sql`
      SELECT position, reached, attempted, correct, latency_ms_sum
        FROM campaign.question_position_stat
       WHERE campaign_id = ${campaignId}
       ORDER BY position
    `);
    return result.rows.map((row) => ({
      position: row.position,
      reached: Number(row.reached),
      attempted: Number(row.attempted),
      correct: Number(row.correct),
      latencyMsSum: Number(row.latency_ms_sum),
    }));
  }

  /**
   * One row per campaign, grouped from one row per person. People who only
   * have a retry row (no scored first attempt) are not counted. A retry
   * counts once it is submitted or abandoned; an open one is still running.
   */
  private async attemptRows(
    where: ReturnType<typeof sql>,
  ): Promise<{ audience: Audience; format: ReportFormat; aggregates: AttemptAggregates }[]> {
    const result = await this.db.execute<{
      audience: string;
      ad_format: AdFormat;
      kind: string;
      people: string;
      first_asked: string;
      first_correct: string;
      best_ratio_sum: number | string;
      attempts: string;
      retried_people: string;
    }>(sql`
      WITH per_person AS (
        SELECT a.campaign_id, a.user_id,
               max(a.correct::float8 / NULLIF(a.asked, 0)) AS best,
               count(*) FILTER (
                 WHERE a.kind = 'in_content' OR a.submitted_at IS NOT NULL OR a.abandoned
               ) AS attempts,
               count(*) FILTER (
                 WHERE a.kind = 'retry' AND (a.submitted_at IS NOT NULL OR a.abandoned)
               ) AS retries,
               COALESCE(sum(a.asked) FILTER (WHERE a.attempt_no = 1 AND a.correct IS NOT NULL), 0)
                 AS first_asked,
               COALESCE(sum(a.correct) FILTER (WHERE a.attempt_no = 1), 0) AS first_correct
          FROM watch.quiz_attempt a
         WHERE ${where}
         GROUP BY a.campaign_id, a.user_id
        HAVING bool_or(a.attempt_no = 1 AND a.correct IS NOT NULL)
      )
      SELECT c.audience, c.ad_format, c.kind,
             count(*) AS people,
             sum(p.first_asked) AS first_asked,
             sum(p.first_correct) AS first_correct,
             COALESCE(sum(p.best), 0) AS best_ratio_sum,
             sum(p.attempts) AS attempts,
             count(*) FILTER (WHERE p.retries > 0) AS retried_people
        FROM per_person p
        JOIN campaign.campaigns c ON c.id = p.campaign_id
       GROUP BY p.campaign_id, c.audience, c.ad_format, c.kind
    `);
    return result.rows.map((row) => ({
      audience: audienceSchema.parse(row.audience),
      format: reportFormatOf(row.ad_format, row.kind === "quick" ? "quick" : "long_form"),
      aggregates: {
        people: Number(row.people),
        firstAsked: Number(row.first_asked),
        firstCorrect: Number(row.first_correct),
        bestRatioSum: Number(row.best_ratio_sum),
        attempts: Number(row.attempts),
        retriedPeople: Number(row.retried_people),
      },
    }));
  }
}

const EMPTY_AGGREGATES: AttemptAggregates = {
  people: 0,
  firstAsked: 0,
  firstCorrect: 0,
  bestRatioSum: 0,
  attempts: 0,
  retriedPeople: 0,
};
