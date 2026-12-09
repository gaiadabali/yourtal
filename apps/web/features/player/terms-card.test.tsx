import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { CampaignTerms } from "@yourtal/contracts/campaign/terms";
import { TermsCard } from "./terms-card";

const base = {
  campaignId: "00000000-0000-4000-8000-000000000001",
  version: 1,
  rewardPoints: 100,
  questionCount: 5,
  scoringRule: "base_only",
  durationSeconds: 60,
  accuracyBonusPoints: 0,
  effectiveFrom: "2026-12-01T00:00:00.000Z",
} as CampaignTerms;

describe("TermsCard with cash", () => {
  it("leads with the cash in AUD $ and puts the points line after it", () => {
    render(
      <TermsCard terms={base} locale="en-AU" rewardCash={{ amountMinor: 500, currency: "AUD" }} />,
    );
    const lines = screen.getByLabelText("Reward terms").querySelectorAll("p");
    expect(lines[0]).toHaveTextContent("Earn up to AUD $5.00");
    expect(lines[1]).toHaveTextContent(/^Up to 100/);
  });

  it("says what each right answer earns in cash for per-question terms", () => {
    render(
      <TermsCard
        terms={{ ...base, scoringRule: "per_question" }}
        locale="en-AU"
        rewardCash={{ amountMinor: 500, currency: "AUD" }}
      />,
    );
    expect(
      screen.getByText("Earn up to AUD $5.00: AUD $1.00 for each right answer"),
    ).toBeInTheDocument();
  });

  it("writes rupiah for an Indonesian viewer", () => {
    render(
      <TermsCard
        terms={base}
        locale="id-ID"
        rewardCash={{ amountMinor: 25000, currency: "IDR" }}
      />,
    );
    expect(screen.getByText(/^Dapat hingga Rp\s?25\.000$/)).toBeInTheDocument();
  });

  it("shows the points alone when the campaign pays no cash", () => {
    render(<TermsCard terms={base} locale="en-AU" />);
    expect(screen.queryByText(/Earn up to/)).not.toBeInTheDocument();
    expect(screen.getByText(/^Up to 100/)).toBeInTheDocument();
  });
});
