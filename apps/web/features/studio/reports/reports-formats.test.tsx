import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toPoints } from "@yourtal/contracts/money";
import type { BrandReport, CampaignReportResult } from "@yourtal/contracts/report";
import { ReportsByFormatPanel } from "./reports-by-format-panel";
import { ReportsCampaignMetricsPanel } from "./reports-campaign-metrics-panel";
import { ReportsCampaignOverviewTable } from "./reports-campaign-overview-table";
import type { ReportsBundle } from "./reports-data";
import { ReportsScreen } from "./reports-screen";

const CAMPAIGN_ID = "00000000-0000-4000-8000-000000000001";

const BRAND: BrandReport = {
  suppressed: false,
  campaigns: 4,
  participants: 640,
  firstAttemptAccuracy: 0.74,
  bestAttemptAccuracy: 0.9,
  attemptsPerPerson: 1.4,
  retriedShare: 0.38,
  byFormat: [
    {
      format: "video",
      campaigns: 2,
      participants: 360,
      firstAttemptAccuracy: 0.72,
      bestAttemptAccuracy: 0.89,
      attemptsPerPerson: 1.4,
      retriedShare: 0.36,
    },
    {
      format: "short",
      campaigns: 1,
      participants: 180,
      firstAttemptAccuracy: 0.78,
      bestAttemptAccuracy: null,
      attemptsPerPerson: null,
      retriedShare: null,
    },
    {
      format: "audio",
      campaigns: 1,
      participants: 100,
      firstAttemptAccuracy: 0.7,
      bestAttemptAccuracy: 0.88,
      attemptsPerPerson: 1.6,
      retriedShare: 0.5,
    },
  ],
};

function report(overrides: Partial<Extract<CampaignReportResult, { suppressed: false }>> = {}) {
  return {
    campaignId: CAMPAIGN_ID,
    suppressed: false as const,
    rewardedViews: 40,
    completions: 30,
    completionRate: 0.75,
    averageWatchTimeSeconds: 50,
    questionAccuracy: 0.62,
    firstAttemptAccuracy: 0.62,
    bestAttemptAccuracy: 0.9,
    attemptsPerPerson: 1.5,
    retriedShare: 0.5,
    questionFunnel: [],
    pointsSpent: toPoints(1000),
    merchantVouchersRedeemed: 0,
    openViews: null,
    ...overrides,
  };
}

describe("ReportsByFormatPanel", () => {
  it("shows one row per format with its campaigns, people and quiz numbers", () => {
    render(<ReportsByFormatPanel report={BRAND} locale="en-AU" />);
    expect(screen.getByRole("heading", { name: "By format" })).toBeInTheDocument();
    const table = screen.getByRole("table", { name: "Quiz results by ad format" });
    const rows = within(table).getAllByRole("row");
    // Header + three formats, named in words.
    expect(rows).toHaveLength(4);
    expect(within(rows[1]!).getByText("Video")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("360")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("72%")).toBeInTheDocument();
    expect(within(rows[2]!).getByText("Short")).toBeInTheDocument();
    expect(within(rows[3]!).getByText("Audio")).toBeInTheDocument();
  });

  it("keeps the privacy wording for a figure the server withheld, never a dash or a zero", () => {
    render(<ReportsByFormatPanel report={BRAND} locale="en-AU" />);
    const short = within(screen.getByRole("table")).getAllByRole("row")[2]!;
    expect(within(short).getAllByText("Too few to show")).toHaveLength(3);
    expect(within(short).getByText("78%")).toBeInTheDocument();
  });

  it("is left out when the server sent no split, an empty one, no report, or a suppressed roll-up", () => {
    const { byFormat: _split, ...withoutSplit } = BRAND;
    for (const value of [
      undefined,
      null,
      withoutSplit as BrandReport,
      { ...BRAND, byFormat: [] } as BrandReport,
      { suppressed: true, floor: 10 } as BrandReport,
    ]) {
      const { container, unmount } = render(<ReportsByFormatPanel report={value} locale="en-AU" />);
      expect(container).toBeEmptyDOMElement();
      unmount();
    }
  });

  it("speaks Indonesian for an Indonesian business", () => {
    render(<ReportsByFormatPanel report={BRAND} locale="id-ID" />);
    expect(screen.getByRole("heading", { name: "Menurut format" })).toBeInTheDocument();
    expect(
      screen.getByRole("table", { name: "Hasil kuis menurut format iklan" }),
    ).toBeInTheDocument();
  });
});

describe("the format on a campaign's report", () => {
  it("names the format in the report header", () => {
    render(<ReportsCampaignMetricsPanel report={report({ format: "short" })} locale="en-AU" />);
    expect(screen.getByText("Format")).toBeInTheDocument();
    expect(screen.getByText("Short")).toBeInTheDocument();
  });

  it("names it for a suppressed report too, and says nothing when the server sent none", () => {
    const { rerender } = render(
      <ReportsCampaignMetricsPanel
        report={{
          campaignId: CAMPAIGN_ID,
          format: "image",
          suppressed: true,
          floor: 10,
          openViews: null,
        }}
        locale="en-AU"
      />,
    );
    expect(screen.getByText("Image")).toBeInTheDocument();
    rerender(<ReportsCampaignMetricsPanel report={report()} locale="en-AU" />);
    expect(screen.queryByText("Format")).not.toBeInTheDocument();
  });

  it("adds a Format column to the campaign table, a dash where the report has none", () => {
    const campaigns = [
      { id: CAMPAIGN_ID, title: "Launch", status: "active", questionCount: 5, scoringRule: null },
      {
        id: "00000000-0000-4000-8000-000000000002",
        title: "Older",
        status: "ended",
        questionCount: 3,
        scoringRule: null,
      },
    ] as const;
    render(
      <ReportsCampaignOverviewTable
        campaigns={campaigns}
        reports={{ [CAMPAIGN_ID]: report({ format: "audio" }), [campaigns[1].id]: report() }}
        locale="en-AU"
      />,
    );
    const rows = within(screen.getByRole("table")).getAllByRole("row");
    expect(within(rows[0]!).getByText("Format")).toBeInTheDocument();
    expect(within(rows[1]!).getByText("Audio")).toBeInTheDocument();
    expect(within(rows[2]!).queryByText("Audio")).not.toBeInTheDocument();
  });
});

describe("ReportsScreen with a brand report", () => {
  const bundle: ReportsBundle = {
    campaigns: [],
    questionsByCampaignId: {},
    listings: [],
    vouchers: undefined,
  };

  it("shows the By format section for an advertiser, and hides it when there is no split", () => {
    const { rerender } = render(
      <ReportsScreen
        bundle={bundle}
        relationships={["advertiser"]}
        selectedCampaignId={undefined}
        businessQuery=""
        brandReport={BRAND}
        locale="en-AU"
      />,
    );
    expect(screen.getByRole("heading", { name: "By format" })).toBeInTheDocument();
    rerender(
      <ReportsScreen
        bundle={bundle}
        relationships={["advertiser"]}
        selectedCampaignId={undefined}
        businessQuery=""
        locale="en-AU"
      />,
    );
    expect(screen.queryByRole("heading", { name: "By format" })).not.toBeInTheDocument();
  });

  it("never shows it to a business that is only a supplier", () => {
    render(
      <ReportsScreen
        bundle={bundle}
        relationships={["supplier"]}
        selectedCampaignId={undefined}
        businessQuery=""
        brandReport={BRAND}
        locale="en-AU"
      />,
    );
    expect(screen.queryByRole("heading", { name: "By format" })).not.toBeInTheDocument();
  });
});
