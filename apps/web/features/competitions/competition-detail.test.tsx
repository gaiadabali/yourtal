import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import {
  ENTERED_COMPETITION,
  ENTRY_FORM_SIMULATED,
  LOST_COMPETITION,
  OFFERS_NOW_MS,
  OPEN_COMPETITION,
  WON_COMPETITION,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { CompetitionDetail } from "./competition-detail";
import { CompetitionList } from "./competition-list";

const DEMO_DRAW = "Demo draw. The winner is picked the same way, but it runs without a permit.";

vi.mock("./competition-actions", () => ({ enterCompetitionAction: vi.fn() }));

describe("CompetitionDetail", () => {
  it("labels a demo draw and shows the seed commitment with its one-line explainer", () => {
    renderOffers(
      <CompetitionDetail
        competition={OPEN_COMPETITION}
        entryForm={ENTRY_FORM_SIMULATED}
        nowMs={OFFERS_NOW_MS}
      />,
    );
    expect(screen.getByText(DEMO_DRAW)).toBeInTheDocument();
    const commitment = screen.getByTestId("seed-commitment");
    expect(commitment.tagName).toBe("CODE");
    expect(commitment).toHaveTextContent("a1a1a1a1a1…a1a1a1");
    expect(
      screen.getByText("Fixed before entries opened; checked at the draw."),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("revealed-seed")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enter with my avatar" })).toBeInTheDocument();
  });

  it("shows no demo label on a permitted competition", () => {
    renderOffers(
      <CompetitionDetail competition={WON_COMPETITION} entryForm={null} nowMs={OFFERS_NOW_MS} />,
    );
    expect(screen.queryByText(DEMO_DRAW)).not.toBeInTheDocument();
  });

  it("shows the win and the revealed seed once drawn", () => {
    renderOffers(
      <CompetitionDetail competition={WON_COMPETITION} entryForm={null} nowMs={OFFERS_NOW_MS} />,
    );
    expect(screen.getByText("You won. Your prize is in your wallet.")).toBeInTheDocument();
    expect(screen.getByText("Drawn from 128 entries.")).toBeInTheDocument();
    expect(screen.getByTestId("revealed-seed")).toHaveTextContent("b2b2b2b2b2…b2b2b2");
    expect(screen.queryByRole("button", { name: "Enter with my avatar" })).not.toBeInTheDocument();
  });

  it("says not this time for a loss", () => {
    renderOffers(
      <CompetitionDetail competition={LOST_COMPETITION} entryForm={null} nowMs={OFFERS_NOW_MS} />,
    );
    expect(screen.getByText("Not this time. Thanks for entering.")).toBeInTheDocument();
  });
});

describe("CompetitionList", () => {
  it("groups open competitions, the member's entries and closed ones", () => {
    renderOffers(
      <CompetitionList
        competitions={[OPEN_COMPETITION, WON_COMPETITION]}
        mine={[ENTERED_COMPETITION]}
        nowMs={OFFERS_NOW_MS}
      />,
    );
    const open = screen.getByRole("region", { name: "Open now" });
    expect(within(open).getByRole("link", { name: "A month of free coffee" })).toHaveAttribute(
      "href",
      `/competitions/${OPEN_COMPETITION.competitionId}`,
    );
    expect(
      within(screen.getByRole("region", { name: "My entries" })).getByText("You're in"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("region", { name: "Closed" })).getByText("You won"),
    ).toBeInTheDocument();
  });

  it("has an empty state for no competitions and for no entries", () => {
    renderOffers(<CompetitionList competitions={[]} mine={[]} nowMs={OFFERS_NOW_MS} />);
    expect(screen.getByText("No competitions right now")).toBeInTheDocument();
    expect(screen.getByText("No entries yet")).toBeInTheDocument();
  });
});
