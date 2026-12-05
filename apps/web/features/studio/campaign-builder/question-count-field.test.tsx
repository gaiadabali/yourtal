import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StudioIntlProvider } from "../studio-test-i18n";
import type { CampaignDraft } from "./campaign-draft";
import { createEmptyCampaignDraft } from "./campaign-draft-fixtures";
import { QuestionCountField } from "./question-count-field";

function renderField(overrides: Partial<CampaignDraft>, onChange = vi.fn()) {
  render(
    <StudioIntlProvider>
      <QuestionCountField
        draft={{ ...createEmptyCampaignDraft("b", "Kopi"), ...overrides }}
        onChange={onChange}
      />
    </StudioIntlProvider>,
  );
  return onChange;
}

describe("QuestionCountField: questions always come after the content", () => {
  it("says a video's questions come in a quiz after it finishes, whatever its length", () => {
    renderField({ adFormat: "video", durationSeconds: 900 });
    expect(
      screen.getByText(/questions come in a quiz after the video finishes/),
    ).toBeInTheDocument();
    expect(screen.queryByText(/appear during the video/)).not.toBeInTheDocument();
    expect(screen.queryByText(/under 3 minutes/)).not.toBeInTheDocument();
  });

  it("lets a Short set 3 to 10 questions like any campaign, and says they come after it", async () => {
    const onChange = renderField({ adFormat: "video", kind: "quick", durationSeconds: 30 });
    const field = screen.getByRole("spinbutton", { name: "Questions per viewer" });
    expect(field).toBeEnabled();
    expect(field).toHaveValue(5);
    expect(screen.getByText(/This applies to Shorts too/)).toBeInTheDocument();

    await userEvent.clear(field);
    await userEvent.type(field, "8");
    expect(onChange).toHaveBeenLastCalledWith(8);
  });

  it("words the image and audio variants for their own content", () => {
    renderField({ adFormat: "image" });
    expect(screen.getByText(/after viewers have looked at the image/)).toBeInTheDocument();
  });

  it("words the audio variant", () => {
    renderField({ adFormat: "audio" });
    expect(screen.getByText(/after the clip finishes/)).toBeInTheDocument();
  });
});
