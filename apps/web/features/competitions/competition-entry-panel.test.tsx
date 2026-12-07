import "@testing-library/jest-dom/vitest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  ENTRY_FORM_EMAIL_ONLY,
  ENTRY_FORM_SIMULATED,
  OPEN_COMPETITION,
} from "@/features/offers/offers-fixtures";
import { renderOffers } from "@/features/offers/offers-test-i18n";
import { CompetitionEntryPanel } from "./competition-entry-panel";
import { enterCompetitionAction } from "./competition-actions";

vi.mock("./competition-actions", () => ({ enterCompetitionAction: vi.fn() }));
const enter = vi.mocked(enterCompetitionAction);

beforeEach(() => enter.mockReset());

describe("CompetitionEntryPanel", () => {
  it("fills the form from the avatar, with a demo label on the simulated phone and P.O. Box", () => {
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_SIMULATED} region="AU" />);
    expect(screen.getByTestId("entry-avatar-name")).toHaveTextContent("Brave Otter");
    expect(screen.getByText("braveotter@yourtal.gaiada.com")).toBeInTheDocument();
    expect(screen.getByText("+61491570110")).toBeInTheDocument();
    // Email is real; phone and P.O. Box are the two simulated slots.
    expect(screen.getAllByText("Demo")).toHaveLength(2);
    expect(screen.getByTestId("contact-via")).toHaveTextContent(
      "The business can contact your avatar using these details.",
    );
  });

  it("asks for nothing: no text field, one button", () => {
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_SIMULATED} region="AU" />);
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Enter with my avatar" })).toBeEnabled();
  });

  it("shows 'Not issued yet' and says the business will email the avatar when no contact is issued", () => {
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_EMAIL_ONLY} region="AU" />);
    expect(screen.getAllByText("Not issued yet")).toHaveLength(2);
    expect(screen.queryByText("Demo")).not.toBeInTheDocument();
    expect(screen.getByText("The business will contact your avatar by email.")).toBeInTheDocument();
  });

  it("enters with one tap and then says so", async () => {
    enter.mockResolvedValue({ ok: true, value: { ...OPEN_COMPETITION, entered: true } });
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_SIMULATED} region="AU" />);
    await userEvent.click(screen.getByRole("button", { name: "Enter with my avatar" }));
    expect(enter).toHaveBeenCalledWith(OPEN_COMPETITION.competitionId);
    expect(await screen.findByText("You're in. Good luck!")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Enter with my avatar" })).not.toBeInTheDocument();
  });

  it("words a refusal from the API's own code", async () => {
    enter.mockResolvedValue({ ok: false, code: "competition_closed" });
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_SIMULATED} region="AU" />);
    await userEvent.click(screen.getByRole("button", { name: "Enter with my avatar" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("This competition has closed.");
  });

  it("explains why entry is blocked instead of showing a dead button", () => {
    renderOffers(
      <CompetitionEntryPanel
        form={{ ...ENTRY_FORM_SIMULATED, canEnter: false, blockedReason: "closed" }}
        region="AU"
      />,
    );
    expect(screen.queryByRole("button", { name: "Enter with my avatar" })).not.toBeInTheDocument();
    expect(screen.getByText("This competition has closed.")).toBeInTheDocument();
  });

  it("shows the receipt when the member is already in", () => {
    renderOffers(
      <CompetitionEntryPanel
        form={{ ...ENTRY_FORM_SIMULATED, canEnter: false, blockedReason: "already_entered" }}
        region="AU"
        enteredAt="2026-12-06T04:00:00.000Z"
      />,
    );
    expect(screen.getByRole("status")).toHaveTextContent(/Entered 6 Dec 2026/);
  });

  it("reads in Bahasa Indonesia", () => {
    renderOffers(<CompetitionEntryPanel form={ENTRY_FORM_EMAIL_ONLY} region="AU" />, "id-ID");
    expect(screen.getByRole("button", { name: "Ikut dengan avatarku" })).toBeInTheDocument();
    expect(screen.getByText("Bisnis akan menghubungi avatarmu lewat email.")).toBeInTheDocument();
  });
});
