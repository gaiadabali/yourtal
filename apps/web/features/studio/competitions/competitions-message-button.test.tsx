import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AU_JURISDICTIONS,
  OFFERS_NOW_MS,
  STUDIO_COMPETITIONS,
  STUDIO_ENTRIES,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { listCompetitionEntriesAction } from "./competitions-actions";
import { CompetitionsScreen } from "./competitions-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("./competitions-actions", () => ({
  createCompetitionAction: vi.fn(),
  drawCompetitionAction: vi.fn(),
  listCompetitionEntriesAction: vi.fn(),
}));
vi.mock("@/features/studio/avatar-message/avatar-message-actions", () => ({
  sendAvatarMessageAction: vi.fn(),
}));
const entries = vi.mocked(listCompetitionEntriesAction);

beforeEach(() => entries.mockReset());

function renderScreen(messagesAvailable: boolean, canEdit = true) {
  return renderOffers(
    <CompetitionsScreen
      data={{
        ...STUDIO_COMPETITIONS,
        availability: { ...STUDIO_COMPETITIONS.availability, messagesAvailable },
      }}
      businessId="b0000000-0000-4000-8000-000000000001"
      jurisdictions={AU_JURISDICTIONS}
      nowMs={OFFERS_NOW_MS}
      canEdit={canEdit}
    />,
  );
}

const card = (title: string) =>
  screen.getAllByTestId("studio-competition").find((el) => within(el).queryByText(title))!;

describe("Message avatar on competitions", () => {
  it("is on every entrant and on the winner while messaging is on", async () => {
    entries.mockResolvedValue({ ok: true, value: STUDIO_ENTRIES });
    renderScreen(true);
    const open = card("Summer coffee giveaway");
    await userEvent.click(within(open).getByRole("button", { name: "View entries" }));
    for (const entry of STUDIO_ENTRIES) {
      // The table and the stacked list are both in jsdom (CSS hides one), so there are two.
      expect(
        (
          await within(open).findAllByRole("button", {
            name: `Message avatar: ${entry.avatarName}`,
          })
        ).length,
      ).toBeGreaterThan(0);
    }
    const drawn = card("Autumn dinner draw");
    expect(
      within(drawn).getByRole("button", { name: "Message avatar: Quiet Heron" }),
    ).toBeInTheDocument();
  });

  it("is hidden everywhere while messaging is off", async () => {
    entries.mockResolvedValue({ ok: true, value: STUDIO_ENTRIES });
    renderScreen(false);
    const open = card("Summer coffee giveaway");
    await userEvent.click(within(open).getByRole("button", { name: "View entries" }));
    expect(await within(open).findByRole("table")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Message avatar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("columnheader", { name: "Message" })).not.toBeInTheDocument();
  });

  it("is hidden from a role that may only look", () => {
    renderScreen(true, false);
    expect(screen.queryByRole("button", { name: /Message avatar/ })).not.toBeInTheDocument();
  });
});
