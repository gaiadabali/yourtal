import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CampaignReportResult } from "@yourtal/contracts/report";
import { ReportsCampaignMetricsPanel } from "./reports-campaign-metrics-panel";
import { reportChannel } from "./reports-channel";

describe("reportChannel", () => {
  it("reads a known channel and ignores anything else", () => {
    expect(reportChannel({ channel: "print_code" })).toBe("print_code");
    expect(reportChannel({ channel: "carrier_pigeon" })).toBeUndefined();
    expect(reportChannel({})).toBeUndefined();
    expect(reportChannel(null)).toBeUndefined();
  });
});

describe("campaign report channel", () => {
  const report = (channel?: string) =>
    ({
      suppressed: true,
      floor: 10,
      format: "video",
      ...(channel ? { channel } : {}),
    }) as unknown as CampaignReportResult;

  it("sits beside the format on the campaign's metrics", () => {
    render(<ReportsCampaignMetricsPanel report={report("direct_mail")} locale="en-AU" />);
    expect(screen.getByText("Format")).toBeVisible();
    expect(screen.getByText("Channel")).toBeVisible();
    expect(screen.getByText("Direct mail")).toBeVisible();
  });

  it("reads in Bahasa Indonesia", () => {
    render(<ReportsCampaignMetricsPanel report={report("broadcast_response")} locale="id-ID" />);
    expect(screen.getByText("TV atau radio")).toBeVisible();
  });

  it("is left out when the report carries none", () => {
    render(<ReportsCampaignMetricsPanel report={report()} locale="en-AU" />);
    expect(screen.queryByText("Channel")).toBeNull();
  });
});
