import { errAsync, okAsync } from "neverthrow";
import type { ResultAsync } from "neverthrow";
import { toPoints } from "@yourtal/contracts/money";
import type { CampaignReportResult, ChannelBreakdownRow } from "@yourtal/contracts/report";
import type { LedgerInternalClient } from "../../../shared/ledger-client/ledger-internal-client";
import type { VoucherInternalClient } from "../../../shared/voucher-client/voucher-internal-client";
import type { CampaignReportRepository } from "../persistence/campaign-report.repository";
import type { GetCampaignReportError } from "../reports.errors";
import { floorChannelBreakdown } from "../channel-breakdown";
import { COHORT_FLOOR } from "../cohort-floor";
import { buildQuestionFunnel, deriveAttemptMetrics } from "../quiz-metrics";
import { wrapPersistence } from "../wrap-reports";

/**
 * 7.6.a: one campaign's own report, aggregates only. Below the F12 cohort
 * floor, EVERY number is withheld together -- they share one denominator
 * (the same session population), so showing completions while hiding views
 * would just let the floor be worked around by division.
 *
 * WP5-T5: with `options.channelBreakdown` on, the report also lists the campaign's code-batch
 * channels with redemption counts. That is its own population, so it has its own floor per row
 * and also rides on a suppressed report. With it off the field is left out entirely.
 */
export function getCampaignReport(
  repo: CampaignReportRepository,
  ledger: Pick<LedgerInternalClient, "campaignSpend">,
  vouchers: Pick<VoucherInternalClient, "merchantCaptureStats">,
  businessId: string,
  campaignId: string,
  options: { channelBreakdown?: boolean } = {},
): ResultAsync<CampaignReportResult, GetCampaignReportError> {
  return wrapPersistence(repo.findOwnedCampaign(businessId, campaignId)).andThen((campaign) => {
    if (campaign === null) {
      return errAsync<CampaignReportResult, GetCampaignReportError>({
        type: "campaign_not_found",
        campaignId,
      });
    }

    const floor = COHORT_FLOOR;

    // Only read when the flag is on, and only after the campaign is known to be the business's own.
    const breakdown = (): Promise<{ channelBreakdown?: ChannelBreakdownRow[] }> =>
      options.channelBreakdown === true
        ? repo
            .channelRedemptionCounts(campaignId)
            .then((counts) => ({ channelBreakdown: floorChannelBreakdown(counts, floor) }))
        : Promise.resolve({});

    return wrapPersistence(Promise.all([repo.sessionAggregates(campaignId), breakdown()])).andThen(
      ([sessions, channels]) =>
        // 11.2.d: its own query, its own floor check -- independent of
        // whether `sessions.rewardedViews` itself clears `floor` below.
        wrapPersistence(repo.openViewCount(campaignId)).andThen((openViewCount) => {
          const openViews = openViewCount < floor ? null : openViewCount;

          if (sessions.rewardedViews < floor) {
            return okAsync<CampaignReportResult, GetCampaignReportError>({
              campaignId,
              format: campaign.format,
              ...(campaign.channel === undefined ? {} : { channel: campaign.channel }),
              suppressed: true,
              floor,
              openViews,
              ...channels,
            });
          }

          return wrapPersistence(
            Promise.all([
              repo.questionAggregates(campaignId),
              repo.attemptAggregates(campaignId),
              repo.questionPositionStats(campaignId),
            ]),
          ).andThen(([questions, attempts, positions]) =>
            ledger
              .campaignSpend(campaignId)
              .mapErr((error): GetCampaignReportError => ({
                type: "ledger_refused",
                code: error.code,
                message: error.message,
              }))
              .andThen((spend) => {
                const today = new Date().toISOString().slice(0, 10);
                return vouchers
                  .merchantCaptureStats({ merchantId: businessId, from: "2000-01-01", to: today })
                  .mapErr((error): GetCampaignReportError => ({
                    type: "voucher_refused",
                    code: error.code,
                    message: error.message,
                  }))
                  .map((captureStats): CampaignReportResult => ({
                    campaignId,
                    format: campaign.format,
                    ...(campaign.channel === undefined ? {} : { channel: campaign.channel }),
                    suppressed: false,
                    rewardedViews: sessions.rewardedViews,
                    completions: sessions.completions,
                    completionRate: sessions.completions / sessions.rewardedViews,
                    averageWatchTimeSeconds: sessions.averageWatchTimeSeconds,
                    questionAccuracy:
                      questions === null ? null : questions.timesCorrect / questions.timesAsked,
                    ...deriveAttemptMetrics(attempts, floor),
                    questionFunnel: buildQuestionFunnel(positions, floor),
                    pointsSpent: toPoints(spend.grantedPoints),
                    merchantVouchersRedeemed: captureStats.captureCount,
                    openViews,
                    ...channels,
                  }));
              }),
          );
        }),
    );
  });
}
