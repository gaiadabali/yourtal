import type { ParticipationChannel } from "@yourtal/contracts/participation";
import type { Audience } from "@yourtal/contracts/audience/audience";
import type { ReportFormat } from "@yourtal/contracts/campaign/ad-format";
import type { BrandCampaignAggregates } from "../brand-roll-up";
import type { ChannelRedemptionCount } from "../channel-breakdown";
import type { AttemptAggregates, FunnelPositionStat } from "../quiz-metrics";

/** 7.6: read-only aggregates against campaign/watch tables. No write method -- Reports never writes anything. */

export interface ReportedCampaign {
  readonly campaignId: string;
  readonly audience: Audience;
  /** docs/16 Y: video, short, image or audio. */
  readonly format: ReportFormat;
  /** Owner 2026-12-07: the participation channel. */
  readonly channel?: ParticipationChannel;
}

export interface SessionAggregates {
  readonly rewardedViews: number;
  readonly completions: number;
  /** `null` when `completions` is 0 -- nothing to average. */
  readonly averageWatchTimeSeconds: number | null;
}

export interface QuestionAggregates {
  readonly timesAsked: number;
  readonly timesCorrect: number;
}

export interface CampaignReportRepository {
  /** `null` if no campaign with this id belongs to this business. */
  findOwnedCampaign(businessId: string, campaignId: string): Promise<ReportedCampaign | null>;
  sessionAggregates(campaignId: string): Promise<SessionAggregates>;
  /** `null` if this campaign has no questions at all. */
  questionAggregates(campaignId: string): Promise<QuestionAggregates | null>;
  /**
   * 11.2.d: anonymous Open Viewing sessions on this campaign
   * (`watch.open_view_session`) — its OWN query, its OWN count, never
   * folded into `sessionAggregates`'s `rewardedViews`. That table has no
   * concept of a "completion" (open views are never claimable, 11.2.b), so
   * this is the one number it has to offer.
   */
  openViewCount(campaignId: string): Promise<number>;
  /**
   * WP5-T5: this campaign's code batches grouped by channel (and medium), with their redemptions
   * that were not voided. Batches nobody entered a code from still list, with 0.
   */
  channelRedemptionCounts(campaignId: string): Promise<ChannelRedemptionCount[]>;
  /** Sums over people with a first attempt (`watch.quiz_attempt`), never a per-user row. */
  attemptAggregates(campaignId: string): Promise<AttemptAggregates>;
  /** First-attempt funnel counters, one row per position that has any. */
  questionPositionStats(campaignId: string): Promise<FunnelPositionStat[]>;
  /** Every campaign of this business with its attempt sums; campaigns nobody attempted are omitted. */
  brandAttemptAggregates(businessId: string): Promise<BrandCampaignAggregates[]>;
}

export const CAMPAIGN_REPORT_REPOSITORY = Symbol("CAMPAIGN_REPORT_REPOSITORY");
