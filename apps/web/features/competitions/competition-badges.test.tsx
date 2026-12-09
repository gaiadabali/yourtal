import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { screen } from "@testing-library/react";
import {
  OFFERS_NOW_MS,
  OPEN_COMPETITION,
  WON_COMPETITION,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { CompetitionBadges } from "./competition-badges";

const DEMO_DRAW = "Demo draw. The winner is picked the same way, but it runs without a permit.";

describe("CompetitionBadges", () => {
  it("shows the Demo badge and its line for a draw run without a permit", () => {
    renderOffers(<CompetitionBadges competition={OPEN_COMPETITION} nowMs={OFFERS_NOW_MS} />);
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText(DEMO_DRAW)).toBeInTheDocument();
    expect(screen.queryByText(/Staging|simulation/i)).not.toBeInTheDocument();
  });

  it("shows neither on a permitted competition", () => {
    renderOffers(<CompetitionBadges competition={WON_COMPETITION} nowMs={OFFERS_NOW_MS} />);
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.queryByText(DEMO_DRAW)).not.toBeInTheDocument();
  });

  it("marks GOD's draw and says no prize is sent", () => {
    renderOffers(
      <CompetitionBadges
        competition={{ ...OPEN_COMPETITION, promoter: "god", entered: true }}
        nowMs={OFFERS_NOW_MS}
      />,
    );
    expect(screen.getByText("GOD's draw")).toBeInTheDocument();
    expect(screen.getByText(/no prize is sent to the winner/)).toBeInTheDocument();
  });

  it("says nothing about GOD on a business's own draw", () => {
    renderOffers(<CompetitionBadges competition={OPEN_COMPETITION} nowMs={OFFERS_NOW_MS} />);
    expect(screen.queryByText("GOD's draw")).not.toBeInTheDocument();
  });

  it("reads in Bahasa Indonesia", () => {
    renderOffers(
      <CompetitionBadges competition={OPEN_COMPETITION} nowMs={OFFERS_NOW_MS} />,
      "id-ID",
    );
    expect(
      screen.getByText(
        "Undian demo. Pemenangnya dipilih dengan cara yang sama, tapi undian ini berjalan tanpa izin.",
      ),
    ).toBeInTheDocument();
  });
});
