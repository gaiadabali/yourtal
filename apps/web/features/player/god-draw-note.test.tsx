import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import type { MemberGodDraw } from "@yourtal/contracts/competition/god-draw";
import { OPEN_COMPETITION } from "@/features/offers/offers-fixtures";
import { GodDrawNote } from "./god-draw-note";

const { godDrawStatusActionMock } = vi.hoisted(() => ({ godDrawStatusActionMock: vi.fn() }));
vi.mock("./god-draw-actions", () => ({ godDrawStatusAction: godDrawStatusActionMock }));

const entered: MemberGodDraw = {
  status: "entered",
  jurisdiction: "NSW",
  competition: { ...OPEN_COMPETITION, promoter: "god", entered: true },
  simulated: true,
};
const none = { jurisdiction: null, competition: null, simulated: false };

describe("GodDrawNote (WP5-T3)", () => {
  it("says which state's draw the avatar is in, with the Demo badge and no prize", () => {
    render(<GodDrawNote locale="en-AU" initial={entered} />);
    expect(screen.getByText("Your avatar is in GOD's draw for NSW.")).toBeInTheDocument();
    expect(screen.getByText("Demo")).toBeInTheDocument();
    expect(screen.getByText(/no prize is sent to the winner/)).toBeInTheDocument();
    expect(screen.queryByText(/simulat|staging|test mode/i)).not.toBeInTheDocument();
  });

  it("asks a member with no area to set it, linking to Me", () => {
    render(<GodDrawNote locale="en-AU" initial={{ status: "needs_area", ...none }} />);
    expect(screen.getByRole("link", { name: "Set your area" })).toHaveAttribute("href", "/me");
  });

  it("shows nothing while GOD's draw is off or none is open", () => {
    const { container, rerender } = render(
      <GodDrawNote locale="en-AU" initial={{ status: "off", ...none }} />,
    );
    expect(container).toBeEmptyDOMElement();
    rerender(<GodDrawNote locale="en-AU" initial={{ status: "no_draw", ...none }} />);
    expect(container).toBeEmptyDOMElement();
  });

  it("reads the status itself on the finish screen, in Bahasa Indonesia", async () => {
    godDrawStatusActionMock.mockResolvedValueOnce(entered);
    render(<GodDrawNote locale="id-ID" />);
    await waitFor(() =>
      expect(screen.getByText("Avatarmu sudah ikut undian GOD untuk NSW.")).toBeInTheDocument(),
    );
  });
});
