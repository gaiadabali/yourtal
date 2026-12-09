import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CampaignReportResult, ChannelBreakdownRow } from "@yourtal/contracts/report";
import { ReportsCampaignMetricsPanel } from "./reports-campaign-metrics-panel";
import { ReportsChannelBreakdown } from "./reports-channel-breakdown";

const ROWS: ChannelBreakdownRow[] = [
  { channel: "print_code", medium: null, redemptions: 14 },
  { channel: "direct_mail", medium: null, redemptions: 10 },
  { channel: "broadcast_response", medium: "tv", redemptions: 30 },
  { channel: "broadcast_response", medium: "radio", redemptions: null },
];

describe("ReportsChannelBreakdown", () => {
  it("lists each channel with its count, TV and radio apart, and a hidden one as hidden", () => {
    render(<ReportsChannelBreakdown rows={ROWS} locale="en-AU" />);
    expect(screen.getByRole("heading", { name: "Channels in this plan" })).toBeVisible();
    const section = screen.getByRole("region", { name: "Code entries by channel" });
    for (const text of ["Print code", "Direct mail", "TV", "Radio"]) {
      expect(section).toHaveTextContent(text);
    }
    expect(section).toHaveTextContent("14");
    expect(section).toHaveTextContent("30");
    // Radio is under the floor: hidden, never a zero.
    expect(screen.getByText("Too few to show")).toBeVisible();
  });

  it("names an unsplit broadcast batch as TV or radio", () => {
    render(
      <ReportsChannelBreakdown
        rows={[{ channel: "broadcast_response", medium: null, redemptions: 12 }]}
        locale="en-AU"
      />,
    );
    expect(screen.getByText("TV or radio")).toBeVisible();
  });

  it("reads in Bahasa Indonesia", () => {
    render(<ReportsChannelBreakdown rows={ROWS} locale="id-ID" />);
    expect(screen.getByRole("heading", { name: "Saluran dalam rencana ini" })).toBeVisible();
    expect(screen.getByText("Terlalu sedikit untuk ditampilkan")).toBeVisible();
  });

  it("draws nothing when the API sent no breakdown (the switch is off)", () => {
    const { container } = render(<ReportsChannelBreakdown rows={undefined} locale="en-AU" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("campaign report with the breakdown", () => {
  const report = (extra: object) =>
    ({
      suppressed: true,
      floor: 10,
      format: "video",
      openViews: null,
      ...extra,
    }) as unknown as CampaignReportResult;

  it("shows the section on the campaign's metrics even while the views are suppressed", () => {
    render(
      <ReportsCampaignMetricsPanel report={report({ channelBreakdown: ROWS })} locale="en-AU" />,
    );
    expect(screen.getByRole("heading", { name: "Channels in this plan" })).toBeVisible();
  });

  it("leaves it out when the report carries none", () => {
    render(<ReportsCampaignMetricsPanel report={report({})} locale="en-AU" />);
    expect(screen.queryByText("Channels in this plan")).toBeNull();
  });
});
