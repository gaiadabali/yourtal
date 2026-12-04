import "@testing-library/jest-dom/vitest";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { toPoints } from "@yourtal/contracts/money";
import type { CampaignReport } from "@yourtal/contracts/report";
import { ReportsQuizPanel } from "./reports-quiz-panel";

const REPORT: CampaignReport = {
  campaignId: "00000000-0000-4000-8000-000000000001",
  suppressed: false,
  rewardedViews: 40,
  completions: 30,
  completionRate: 0.75,
  averageWatchTimeSeconds: 50,
  questionAccuracy: 0.62,
  firstAttemptAccuracy: 0.62,
  bestAttemptAccuracy: 0.91,
  attemptsPerPerson: 1.5,
  retriedShare: 0.5,
  questionFunnel: [
    { position: 0, reached: 40, attempted: 38, correct: 30, averageTimeToAnswerMs: 4200 },
    { position: 1, reached: 12, attempted: null, correct: null, averageTimeToAnswerMs: null },
    { position: 2, reached: null, attempted: null, correct: null, averageTimeToAnswerMs: null },
  ],
  pointsSpent: toPoints(1000),
  merchantVouchersRedeemed: 0,
  openViews: null,
};

describe("ReportsQuizPanel", () => {
  it("leads with first-try accuracy and what another go adds", () => {
    render(<ReportsQuizPanel report={REPORT} locale="en-AU" />);
    expect(
      screen.getByText("62% got it right first time, 91% after another go."),
    ).toBeInTheDocument();
    expect(screen.getByText("1.5")).toBeInTheDocument();
  });

  it("falls back to the first-try line when best-try is hidden", () => {
    render(
      <ReportsQuizPanel
        report={{ ...REPORT, bestAttemptAccuracy: null, retriedShare: null }}
        locale="en-AU"
      />,
    );
    expect(screen.getByText("62% got it right first time.")).toBeInTheDocument();
  });

  it("renders the funnel and shows suppressed cells as too few, never zero", () => {
    render(<ReportsQuizPanel report={REPORT} locale="en-AU" />);
    const first = screen.getByRole("row", { name: /Question 1/ });
    expect(within(first).getByText("4.2 s")).toBeInTheDocument();
    const second = screen.getByRole("row", { name: /Question 2/ });
    expect(within(second).getAllByText("Too few to show")).toHaveLength(3);
    const third = screen.getByRole("row", { name: /Question 3/ });
    expect(within(third).getAllByText("Too few to show")).toHaveLength(4);
  });

  it("speaks Bahasa Indonesia", () => {
    render(<ReportsQuizPanel report={REPORT} locale="id-ID" />);
    expect(
      screen.getByText("62% menjawab benar di percobaan pertama, 91% setelah mencoba lagi."),
    ).toBeInTheDocument();
  });
});
