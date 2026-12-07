import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { NextIntlClientProvider } from "next-intl";
import type { MyProfile } from "@yourtal/contracts/profile/api";
import enProfile from "@/messages/en-AU/profileLevels.json";
import { MeLevelsSection } from "./me-levels-section";
import type { MeLevelsActions } from "./me-levels-section";

function profile(overrides: Partial<MyProfile> = {}): MyProfile {
  return {
    eligible: true,
    level: 2,
    upliftBps: 1000,
    levelUpliftBps: { "2": 1000, "3": 2000, "4": 3000 },
    hasInterestsOrDistrict: true,
    inGod: true,
    sources: [
      { source: "occupation", level: 2, enabled: true, codes: ["professionals"], from: ["self"] },
      { source: "spending", level: 3, enabled: false, codes: [], from: [] },
      { source: "inbox", level: 4, enabled: false, codes: [], from: [] },
    ],
    ...overrides,
  };
}

function actions(next: MyProfile = profile()): MeLevelsActions {
  return {
    setOccupation: vi.fn().mockResolvedValue({ ok: true, data: next }),
    setSource: vi.fn().mockResolvedValue({ ok: true, data: next }),
  };
}

function renderSection(initialProfile: MyProfile, a: MeLevelsActions = actions()) {
  render(
    <NextIntlClientProvider locale="en-AU" messages={{ profileLevels: enProfile }}>
      <MeLevelsSection initialProfile={initialProfile} actions={a} />
    </NextIntlClientProvider>,
  );
  return a;
}

describe("MeLevelsSection", () => {
  it("shows the level out of four, the uplift it earns, and what each level earns as points", () => {
    renderSection(profile());
    expect(screen.getByText("Level 2 of 4")).toBeVisible();
    expect(screen.getByRole("progressbar", { name: "Profile level progress" })).toHaveAttribute(
      "aria-valuenow",
      "2",
    );
    expect(screen.getByText("Your level earns +10% points on campaign rewards.")).toBeVisible();
    expect(screen.getByText("+20% points on campaign rewards")).toBeVisible();
    expect(screen.getByText("+30% points on campaign rewards")).toBeVisible();
    expect(screen.queryByText(/money|cash|paid/i)).toBeNull();
  });

  it("says plainly when a level earns nothing yet", () => {
    renderSection(profile({ level: 1, upliftBps: 0, levelUpliftBps: { "2": 0, "3": 0, "4": 0 } }));
    expect(screen.getByText("Your level doesn't earn extra points yet.")).toBeVisible();
    expect(screen.queryByText(/% points on campaign rewards/)).toBeNull();
  });

  it("turns a source on with its own accessible switch and shows the saved result", async () => {
    const user = userEvent.setup();
    const next = profile({
      level: 3,
      sources: [
        { source: "occupation", level: 2, enabled: true, codes: ["professionals"], from: ["self"] },
        {
          source: "spending",
          level: 3,
          enabled: true,
          codes: ["groceries", "travel"],
          from: ["snapapps"],
        },
        { source: "inbox", level: 4, enabled: false, codes: [], from: [] },
      ],
    });
    const a = renderSection(profile(), actions(next));
    const spending = screen.getByRole("switch", { name: "Use my spending categories" });
    expect(spending).not.toBeChecked();
    await user.click(spending);
    expect(a.setSource).toHaveBeenCalledWith("spending", true);
    expect(await screen.findByText("Held now: Groceries, Travel")).toBeVisible();
    expect(screen.getByRole("switch", { name: "Use my spending categories" })).toBeChecked();
    expect(screen.getByText("Level 3 of 4")).toBeVisible();
  });

  it("explains what is used, that businesses see groups only, and that off deletes", () => {
    renderSection(profile());
    expect(
      screen.getByText(
        /Businesses only ever see groups of people, never you\. Turning one off deletes/,
      ),
    ).toBeVisible();
    expect(screen.getAllByText("Turning it off deletes what we hold from it.")).toHaveLength(3);
    expect(
      screen.getByText(/Not used: what a message says, who sent it or who you wrote to\./),
    ).toBeVisible();
  });

  it("saves the occupation choice, and clears it on 'Prefer not to say'", async () => {
    const user = userEvent.setup();
    const a = renderSection(profile());
    const select = screen.getByRole("combobox", { name: "Your work group" });
    expect(select).toHaveValue("professionals");
    await user.selectOptions(select, "retired");
    expect(a.setOccupation).toHaveBeenCalledWith("retired");
    await user.selectOptions(select, "");
    expect(a.setOccupation).toHaveBeenLastCalledWith(null);
  });

  it("asks for the GOD notice first and keeps the switches off limits until then", () => {
    renderSection(
      profile({
        inGod: false,
        sources: [
          { source: "occupation", level: 2, enabled: false, codes: [], from: [] },
          { source: "spending", level: 3, enabled: false, codes: [], from: [] },
          { source: "inbox", level: 4, enabled: false, codes: [], from: [] },
        ],
      }),
    );
    expect(screen.getByText("Accept the GOD notice first")).toBeVisible();
    expect(screen.getByRole("link", { name: "Go to the notice" })).toHaveAttribute(
      "href",
      "#me-god-group",
    );
    for (const name of [
      "Use my work group",
      "Use my spending categories",
      "Use my inbox interests",
    ]) {
      expect(screen.getByRole("switch", { name })).toBeDisabled();
    }
  });

  it("words the API's refusals in the member's language", async () => {
    const user = userEvent.setup();
    const a = actions();
    vi.mocked(a.setSource).mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 409, code: "god_consent_required", message: "x" },
    });
    renderSection(profile(), a);
    await user.click(screen.getByRole("switch", { name: "Use my spending categories" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Accept the GOD notice first, then try again.",
    );
  });

  it("for a teen is a short note with no controls", () => {
    renderSection(profile({ eligible: false, level: 1, upliftBps: 0, sources: [] }));
    const note = screen.getByText("Profiles are for adults").closest("[role=status]");
    expect(note).not.toBeNull();
    expect(within(note as HTMLElement).getByText(/Teen accounts are never profiled/)).toBeVisible();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("combobox")).toBeNull();
  });
});
