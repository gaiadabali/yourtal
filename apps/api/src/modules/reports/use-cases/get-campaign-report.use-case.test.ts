import { errAsync, okAsync } from "neverthrow";
import { describe, expect, it } from "vitest";
import { toMinorUnits, toPoints } from "@yourtal/contracts/money";
import type { LedgerInternalClient } from "../../../shared/ledger-client/ledger-internal-client";
import type { VoucherInternalClient } from "../../../shared/voucher-client/voucher-internal-client";
import type {
  CampaignReportRepository,
  QuestionAggregates,
  ReportedCampaign,
  SessionAggregates,
} from "../persistence/campaign-report.repository";
import type { ChannelRedemptionCount } from "../channel-breakdown";
import type { AttemptAggregates, FunnelPositionStat } from "../quiz-metrics";
import { COHORT_FLOOR } from "../cohort-floor";
import { getCampaignReport } from "./get-campaign-report.use-case";

const CAMPAIGN_ID = "11111111-1111-4111-8111-111111111111";
const BUSINESS_ID = "22222222-2222-4222-8222-222222222222";

function fakeRepo(overrides: {
  campaign?: ReportedCampaign | null;
  sessions?: SessionAggregates;
  questions?: QuestionAggregates | null;
  openViewCount?: number;
  attempts?: AttemptAggregates;
  positions?: FunnelPositionStat[];
  channelCounts?: ChannelRedemptionCount[];
}): CampaignReportRepository {
  return {
    findOwnedCampaign: () =>
      Promise.resolve(
        overrides.campaign === undefined
          ? { campaignId: CAMPAIGN_ID, audience: "all_ages" as const, format: "video" as const }
          : overrides.campaign,
      ),
    sessionAggregates: () =>
      Promise.resolve(
        overrides.sessions ?? { rewardedViews: 20, completions: 10, averageWatchTimeSeconds: 25 },
      ),
    questionAggregates: () =>
      Promise.resolve(
        overrides.questions === undefined
          ? { timesAsked: 40, timesCorrect: 30 }
          : overrides.questions,
      ),
    openViewCount: () => Promise.resolve(overrides.openViewCount ?? 0),
    attemptAggregates: () =>
      Promise.resolve(
        overrides.attempts ?? {
          people: 20,
          firstAsked: 100,
          firstCorrect: 62,
          bestRatioSum: 18.2,
          attempts: 30,
          retriedPeople: 10,
        },
      ),
    questionPositionStats: () => Promise.resolve(overrides.positions ?? []),
    channelRedemptionCounts: () => Promise.resolve(overrides.channelCounts ?? []),
    brandAttemptAggregates: () => Promise.resolve([]),
  };
}

function fakeLedger(grantedPoints = 5_000): Pick<LedgerInternalClient, "campaignSpend"> {
  return {
    campaignSpend: () =>
      okAsync({
        campaignId: CAMPAIGN_ID,
        allocationId: "alloc-1",
        grantedPoints: toPoints(grantedPoints),
        completions: 10,
      }),
  };
}

function fakeVouchers(captureCount = 3): Pick<VoucherInternalClient, "merchantCaptureStats"> {
  return {
    merchantCaptureStats: () =>
      okAsync({
        merchantId: BUSINESS_ID,
        currency: "AUD" as const,
        captureCount,
        capturedMinor: toMinorUnits(0),
      }),
  };
}

describe("getCampaignReport", () => {
  it("assembles rates and the merchant sentence from every source, above the floor", async () => {
    const result = await getCampaignReport(
      fakeRepo({}),
      fakeLedger(5_000),
      fakeVouchers(3),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    expect(result.isOk()).toBe(true);
    const report = result._unsafeUnwrap();
    if (report.suppressed) throw new Error("expected an unsuppressed report");
    expect(report.rewardedViews).toBe(20);
    expect(report.completions).toBe(10);
    expect(report.completionRate).toBe(0.5);
    expect(report.averageWatchTimeSeconds).toBe(25);
    expect(report.questionAccuracy).toBe(0.75);
    expect(report.firstAttemptAccuracy).toBeCloseTo(0.62);
    expect(report.bestAttemptAccuracy).toBeCloseTo(0.91);
    expect(report.attemptsPerPerson).toBe(1.5);
    expect(report.retriedShare).toBe(0.5);
    expect(report.questionFunnel).toStrictEqual([]);
    expect(report.pointsSpent).toBe(5_000);
    expect(report.merchantVouchersRedeemed).toBe(3);
    // 11.2.d: below its own floor (0 < COHORT_FLOOR), independent of
    // rewardedViews clearing its own.
    expect(report.openViews).toBeNull();
  });

  it("suppresses the whole report -- not just one number -- below the F12 cohort floor", async () => {
    const result = await getCampaignReport(
      fakeRepo({
        sessions: { rewardedViews: COHORT_FLOOR - 1, completions: 2, averageWatchTimeSeconds: 10 },
      }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    expect(result.isOk()).toBe(true);
    const report = result._unsafeUnwrap();
    expect(report).toStrictEqual({
      campaignId: CAMPAIGN_ID,
      format: "video",
      suppressed: true,
      floor: COHORT_FLOOR,
      openViews: null,
    });
  });

  it("12.3.b: shows the report at exactly the cohort floor itself", async () => {
    const result = await getCampaignReport(
      fakeRepo({
        sessions: {
          rewardedViews: COHORT_FLOOR,
          completions: 5,
          averageWatchTimeSeconds: 20,
        },
      }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    const report = result._unsafeUnwrap();
    if (report.suppressed) throw new Error("expected an unsuppressed report at the floor itself");
    expect(report.rewardedViews).toBe(COHORT_FLOOR);
  });

  it("11.2.d: shows open views once they clear the floor, from their OWN query -- never summed with rewardedViews", async () => {
    const result = await getCampaignReport(
      fakeRepo({ openViewCount: COHORT_FLOOR + 5 }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    const report = result._unsafeUnwrap();
    if (report.suppressed) throw new Error("expected an unsuppressed report");
    expect(report.openViews).toBe(COHORT_FLOOR + 5);
    expect(report.rewardedViews).toBe(20); // unaffected by openViews
  });

  it("11.2.d: open views can clear their own floor even while the rest of the report is suppressed", async () => {
    const result = await getCampaignReport(
      fakeRepo({
        sessions: {
          rewardedViews: COHORT_FLOOR - 1,
          completions: 0,
          averageWatchTimeSeconds: null,
        },
        openViewCount: COHORT_FLOOR + 5,
      }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    const report = result._unsafeUnwrap();
    expect(report).toStrictEqual({
      campaignId: CAMPAIGN_ID,
      format: "video",
      suppressed: true,
      floor: COHORT_FLOOR,
      openViews: COHORT_FLOOR + 5,
    });
  });

  it("questionAccuracy is null when no question has been asked yet", async () => {
    const result = await getCampaignReport(
      fakeRepo({ questions: null }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    const report = result._unsafeUnwrap();
    if (report.suppressed) throw new Error("expected an unsuppressed report");
    expect(report.questionAccuracy).toBeNull();
  });

  it("404s (campaign_not_found) for a campaign outside this business", async () => {
    const result = await getCampaignReport(
      fakeRepo({ campaign: null }),
      fakeLedger(),
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    expect(result.isErr()).toBe(true);
    expect(result._unsafeUnwrapErr()).toStrictEqual({
      type: "campaign_not_found",
      campaignId: CAMPAIGN_ID,
    });
  });

  it("surfaces a ledger refusal as ledger_refused", async () => {
    const ledger: Pick<LedgerInternalClient, "campaignSpend"> = {
      campaignSpend: () => errAsync({ code: "region_mismatch", message: "wrong region" }),
    };
    const result = await getCampaignReport(
      fakeRepo({}),
      ledger,
      fakeVouchers(),
      BUSINESS_ID,
      CAMPAIGN_ID,
    );
    expect(result._unsafeUnwrapErr()).toStrictEqual({
      type: "ledger_refused",
      code: "region_mismatch",
      message: "wrong region",
    });
  });
});

describe("getCampaignReport channel breakdown (WP5-T5)", () => {
  const counts: ChannelRedemptionCount[] = [
    { channel: "print_code", medium: null, redemptions: 40 },
    { channel: "direct_mail", medium: null, redemptions: COHORT_FLOOR },
    { channel: "broadcast_response", medium: "tv", redemptions: 25 },
    { channel: "broadcast_response", medium: "radio", redemptions: COHORT_FLOOR - 1 },
    { channel: "sampling", medium: null, redemptions: 0 },
  ];
  const run = (channelBreakdown: boolean, repo = fakeRepo({ channelCounts: counts })) =>
    getCampaignReport(repo, fakeLedger(), fakeVouchers(), BUSINESS_ID, CAMPAIGN_ID, {
      channelBreakdown,
    });

  it("lists each channel with TV and radio apart, hiding counts under the floor", async () => {
    const report = (await run(true))._unsafeUnwrap();
    expect(report.channelBreakdown).toStrictEqual([
      { channel: "print_code", medium: null, redemptions: 40 },
      { channel: "direct_mail", medium: null, redemptions: COHORT_FLOOR },
      { channel: "broadcast_response", medium: "tv", redemptions: 25 },
      // Hidden, not shown as a number or a zero.
      { channel: "broadcast_response", medium: "radio", redemptions: null },
      { channel: "sampling", medium: null, redemptions: null },
    ]);
  });

  it("leaves the field out, and never reads the batches, with the flag off", async () => {
    let read = false;
    const repo = {
      ...fakeRepo({ channelCounts: counts }),
      channelRedemptionCounts: () => {
        read = true;
        return Promise.resolve(counts);
      },
    };
    const report = (await run(false, repo))._unsafeUnwrap();
    expect("channelBreakdown" in report).toBe(false);
    expect(read).toBe(false);
  });

  it("also rides on a suppressed report, since code entries are a separate population", async () => {
    const report = (
      await run(
        true,
        fakeRepo({
          channelCounts: counts,
          sessions: { rewardedViews: 2, completions: 1, averageWatchTimeSeconds: 10 },
        }),
      )
    )._unsafeUnwrap();
    expect(report.suppressed).toBe(true);
    expect(report.channelBreakdown).toHaveLength(5);
  });

  it("does not read the batches for a campaign that is not the business's own", async () => {
    let read = false;
    const repo = {
      ...fakeRepo({ campaign: null }),
      channelRedemptionCounts: () => {
        read = true;
        return Promise.resolve(counts);
      },
    };
    const result = await run(true, repo);
    expect(result.isErr()).toBe(true);
    expect(read).toBe(false);
  });
});
