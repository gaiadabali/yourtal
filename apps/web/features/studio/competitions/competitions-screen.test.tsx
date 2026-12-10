import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AU_JURISDICTIONS,
  OFFERS_NOW_MS,
  STUDIO_COMPETITIONS,
  STUDIO_COMPETITIONS_NO_PERMIT,
  STUDIO_ENTRIES,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import {
  createCompetitionAction,
  drawCompetitionAction,
  listCompetitionEntriesAction,
} from "./competitions-actions";
import { CompetitionsScreen } from "./competitions-screen";
import { offeredJurisdictions } from "./competition-jurisdictions";
import { readCompetitionForm } from "./competition-form-values";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("./competitions-actions", () => ({
  createCompetitionAction: vi.fn(),
  drawCompetitionAction: vi.fn(),
  listCompetitionEntriesAction: vi.fn(),
}));
const create = vi.mocked(createCompetitionAction);
const draw = vi.mocked(drawCompetitionAction);
const entries = vi.mocked(listCompetitionEntriesAction);

beforeEach(() => {
  create.mockReset();
  draw.mockReset();
  entries.mockReset();
  refresh.mockReset();
});

function renderScreen(data = STUDIO_COMPETITIONS, canEdit = true) {
  return renderOffers(
    <CompetitionsScreen
      data={data}
      businessId="b0000000-0000-4000-8000-000000000001"
      jurisdictions={data.availability.mode === null ? [] : AU_JURISDICTIONS}
      nowMs={OFFERS_NOW_MS}
      canEdit={canEdit}
    />,
  );
}

const card = (title: string) =>
  screen.getAllByTestId("studio-competition").find((el) => within(el).queryByText(title))!;

describe("CompetitionsScreen availability", () => {
  it("says a permit is needed, and offers no create form, when no mode applies", () => {
    renderScreen(STUDIO_COMPETITIONS_NO_PERMIT);
    expect(
      screen.getByText("Competitions need a permit before they can run here."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create competition" })).not.toBeInTheDocument();
    expect(screen.getByText("No competitions yet")).toBeInTheDocument();
  });

  it("labels a staging simulation and offers the create form", () => {
    renderScreen();
    expect(
      screen.getAllByText("Staging simulation: no real draw or permit").length,
    ).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Create competition" })).toBeInTheDocument();
  });

  it("hides the create form and the draw button from a role that may only view", () => {
    renderScreen(STUDIO_COMPETITIONS, false);
    expect(screen.queryByRole("button", { name: "Create competition" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Draw winner" })).not.toBeInTheDocument();
  });
});

describe("drawing", () => {
  it("disables Draw until the competition has closed, with the reason", () => {
    renderScreen();
    const open = card("Summer coffee giveaway");
    const button = within(open).getByRole("button", { name: "Draw winner" });
    expect(button).toBeDisabled();
    expect(
      within(open).getByText("You can draw once the competition has closed."),
    ).toBeInTheDocument();
  });

  it("enables Draw after close and shows the draw record once drawn", async () => {
    const [, closed] = STUDIO_COMPETITIONS.competitions;
    draw.mockResolvedValue({
      ok: true,
      value: {
        ...closed!,
        state: "drawn",
        draw: {
          algorithm: "hmac-sha256(seed, competitionId:entriesDigest) mod n, v1",
          seed: "d4".repeat(32),
          entriesDigest: "e5".repeat(32),
          entryCount: 3,
          winnerIndex: 1,
          drawnAt: "2026-12-07T04:00:00.000Z",
        },
        winner: STUDIO_ENTRIES[1]!,
      },
    });
    renderScreen();
    const item = card("Winter special");
    await userEvent.click(within(item).getByRole("button", { name: "Draw winner" }));
    expect(draw).toHaveBeenCalledWith(
      "b0000000-0000-4000-8000-000000000001",
      closed!.competitionId,
    );
    expect(await within(item).findByTestId("draw-winner")).toHaveTextContent("Winner: Quiet Heron");
    expect(within(item).getByTestId("draw-seed")).toHaveTextContent("d4d4d4d4d4…d4d4d4");
    expect(within(item).queryByRole("button", { name: "Draw winner" })).not.toBeInTheDocument();
  });

  it("shows the record straight away for a competition already drawn", () => {
    renderScreen();
    const drawn = card("Autumn dinner draw");
    expect(within(drawn).getByText("Draw record")).toBeInTheDocument();
    expect(within(drawn).getByTestId("draw-winner")).toHaveTextContent("Winner: Quiet Heron");
  });

  it("words the API's refusal", async () => {
    draw.mockResolvedValue({ ok: false, code: "competition_already_drawn" });
    renderScreen();
    await userEvent.click(
      within(card("Winter special")).getByRole("button", { name: "Draw winner" }),
    );
    expect(await screen.findByText("This competition has already been drawn.")).toBeInTheDocument();
  });
});

describe("entries", () => {
  it("loads the entries on request and shows avatars only", async () => {
    entries.mockResolvedValue({ ok: true, value: STUDIO_ENTRIES });
    renderScreen();
    const item = card("Summer coffee giveaway");
    await userEvent.click(within(item).getByRole("button", { name: "View entries" }));
    expect((await within(item).findAllByText("Brave Otter")).length).toBeGreaterThan(0);
    expect(within(item).getAllByText("braveotter@yourtal.gaiada.com").length).toBeGreaterThan(0);
    expect(within(item).getAllByText("Avatar contacts").length).toBeGreaterThan(0);
    expect(within(item).getByText(/never see who is behind one/)).toBeInTheDocument();
    expect(entries).toHaveBeenCalledTimes(1);
  });

  it("says so when the entries cannot be loaded", async () => {
    entries.mockResolvedValue({ ok: false, code: "failed" });
    renderScreen();
    await userEvent.click(
      within(card("Summer coffee giveaway")).getByRole("button", { name: "View entries" }),
    );
    expect(
      await screen.findByText("Couldn't load the entries. Try again in a minute."),
    ).toBeInTheDocument();
  });
});

describe("create form", () => {
  it("offers only the jurisdictions it was given", () => {
    renderScreen();
    const select = screen.getByLabelText("Permit jurisdiction");
    expect(within(select).getAllByRole("option")).toHaveLength(8);
    expect(within(select).queryByRole("option", { name: "Indonesia" })).not.toBeInTheDocument();
  });

  it("refuses an incomplete form without calling the API", async () => {
    renderScreen();
    await userEvent.click(screen.getByRole("button", { name: "Create competition" }));
    expect(screen.getByRole("alert")).toHaveTextContent(/Check the highlighted fields/);
    expect(create).not.toHaveBeenCalled();
  });

  it("creates the competition, then refreshes the list", async () => {
    create.mockResolvedValue({ ok: true, value: STUDIO_COMPETITIONS.competitions[0]! });
    renderScreen();
    await userEvent.type(screen.getByLabelText("Competition title"), "Spring giveaway");
    await userEvent.type(screen.getByLabelText("Prize"), "Brunch for two");
    await userEvent.type(
      screen.getByLabelText("Terms and conditions"),
      "Open to adults. One entry each. The draw is made after the close.",
    );
    await userEvent.type(screen.getByLabelText("Opens"), "2026-12-20T09:00");
    await userEvent.type(screen.getByLabelText("Closes"), "2026-12-27T09:00");
    await userEvent.click(screen.getByRole("button", { name: "Create competition" }));
    expect(create).toHaveBeenCalledTimes(1);
    const [, body] = create.mock.calls[0]!;
    expect(body).toMatchObject({
      title: "Spring giveaway",
      prizeTitle: "Brunch for two",
      prizeValidDays: 30,
      jurisdiction: "NSW",
    });
    expect(await screen.findByText("Competition created.")).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it("words a refusal for a missing permit", async () => {
    create.mockResolvedValue({ ok: false, code: "competitions_not_permitted" });
    renderScreen();
    await userEvent.type(screen.getByLabelText("Competition title"), "Spring giveaway");
    await userEvent.type(screen.getByLabelText("Prize"), "Brunch for two");
    await userEvent.type(
      screen.getByLabelText("Terms and conditions"),
      "Open to adults. One entry each. The draw is made after the close.",
    );
    await userEvent.type(screen.getByLabelText("Opens"), "2026-12-20T09:00");
    await userEvent.type(screen.getByLabelText("Closes"), "2026-12-27T09:00");
    await userEvent.click(screen.getByRole("button", { name: "Create competition" }));
    expect(
      await screen.findAllByText("Competitions need a permit before they can run here."),
    ).not.toHaveLength(0);
  });
});

describe("prize handover picker", () => {
  const withHandovers = {
    ...STUDIO_COMPETITIONS,
    availability: { ...STUDIO_COMPETITIONS.availability, handoversAvailable: true },
  };
  async function fillRequired() {
    await userEvent.type(screen.getByLabelText("Competition title"), "Spring giveaway");
    await userEvent.type(screen.getByLabelText("Prize"), "Brunch for two");
    await userEvent.type(
      screen.getByLabelText("Terms and conditions"),
      "Open to adults. One entry each. The draw is made after the close.",
    );
    await userEvent.type(screen.getByLabelText("Opens"), "2026-12-20T09:00");
    await userEvent.type(screen.getByLabelText("Closes"), "2026-12-27T09:00");
  }

  it("is hidden while handovers are not available", () => {
    renderScreen();
    expect(screen.queryByText("How the prize reaches the winner")).not.toBeInTheDocument();
  });

  it("defaults to the counter and sends the ticked ways", async () => {
    create.mockResolvedValue({ ok: true, value: STUDIO_COMPETITIONS.competitions[0]! });
    renderScreen(withHandovers);
    expect(await screen.findByRole("checkbox", { name: "At the counter" })).toBeChecked();
    await fillRequired();
    await userEvent.click(screen.getByRole("checkbox", { name: "By post" }));
    await userEvent.click(screen.getByRole("button", { name: "Create competition" }));
    expect(create.mock.calls[0]![1]).toMatchObject({ prizeHandoverMethods: ["counter", "post"] });
  });

  it("refuses a form with nothing ticked", async () => {
    renderScreen(withHandovers);
    await fillRequired();
    await userEvent.click(await screen.findByRole("checkbox", { name: "At the counter" }));
    await userEvent.click(screen.getByRole("button", { name: "Create competition" }));
    expect(screen.getByText("Tick at least one way.")).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it("reads the methods in the form values", () => {
    const base = {
      title: "Spring giveaway",
      prizeTitle: "Brunch",
      prizeDescription: "",
      prizeValidDays: "30",
      terms: "x".repeat(20),
      opensAt: "2026-12-20T09:00",
      closesAt: "2026-12-27T09:00",
    };
    expect(readCompetitionForm(base, "NSW")).toMatchObject({
      ok: true,
      body: { prizeHandoverMethods: ["counter"] },
    });
    expect(readCompetitionForm(base, "NSW", [])).toEqual({
      ok: false,
      invalid: ["prizeHandoverMethods"],
    });
  });
});

describe("offeredJurisdictions", () => {
  it("gives an AU business the states and territories, and an ID business Indonesia", () => {
    expect(offeredJurisdictions("AU", "staging_simulation", [])).toEqual([...AU_JURISDICTIONS]);
    expect(offeredJurisdictions("ID", "staging_simulation", [])).toEqual(["ID"]);
  });

  it("limits a permitted business to the jurisdictions with a permit on file", () => {
    expect(offeredJurisdictions("AU", "permitted", ["NSW", "VIC", "ID"])).toEqual(["NSW", "VIC"]);
  });

  it("offers nothing when competitions are not available", () => {
    expect(offeredJurisdictions("AU", null, [])).toEqual([]);
  });
});

describe("readCompetitionForm", () => {
  const valid = {
    title: "Spring giveaway",
    prizeTitle: "Brunch",
    prizeDescription: "",
    prizeValidDays: "30",
    terms: "x".repeat(20),
    opensAt: "2026-12-20T09:00",
    closesAt: "2026-12-27T09:00",
  };

  it("passes a valid form with ISO instants", () => {
    const result = readCompetitionForm(valid, "NSW");
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.body.opensAt).toMatch(/^2026-12-\d\dT\d\d:\d\d:00\.000Z$/);
      expect(result.body.jurisdiction).toBe("NSW");
    }
  });

  it("flags each field that breaks the contract's rules", () => {
    const result = readCompetitionForm(
      { ...valid, title: "ab", terms: "short", closesAt: "2026-12-19T09:00", prizeValidDays: "0" },
      "NSW",
    );
    expect(result).toEqual({
      ok: false,
      invalid: ["title", "prizeValidDays", "terms", "closesAt"],
    });
  });

  it("refuses a run longer than a year", () => {
    expect(readCompetitionForm({ ...valid, closesAt: "2028-01-01T09:00" }, "NSW")).toEqual({
      ok: false,
      invalid: ["closesAt"],
    });
  });
});
