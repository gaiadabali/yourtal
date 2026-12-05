import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { StudioIntlProvider } from "../studio-test-i18n";
import { CampaignEditorAccessibleText } from "./campaign-editor-accessible-text";

function Harness({
  format,
  initial = "",
  onText = vi.fn(),
  disabled,
}: {
  format: AdFormat;
  initial?: string;
  onText?: (value: string) => void;
  disabled?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <StudioIntlProvider>
      <CampaignEditorAccessibleText
        format={format}
        value={value}
        disabled={disabled}
        onChange={(next) => {
          setValue(next);
          onText(next);
        }}
      />
    </StudioIntlProvider>
  );
}

describe("CampaignEditorAccessibleText", () => {
  it("renders nothing for a video", () => {
    const { container } = render(<Harness format="video" />);
    expect(container).toBeEmptyDOMElement();
  });

  it("gives an image a required, labelled alt text field with a character counter", async () => {
    const onText = vi.fn();
    render(<Harness format="image" onText={onText} />);
    const field = screen.getByRole("textbox", {
      name: "Describe the image for people who cannot see it",
    });
    expect(field).toBeRequired();
    expect(field).toHaveAttribute("maxlength", "250");
    expect(screen.getByText(/0 of 250 characters/)).toBeInTheDocument();

    await userEvent.type(field, "Two coffees");
    expect(onText).toHaveBeenLastCalledWith("Two coffees");
    expect(screen.getByText(/11 of 250 characters/)).toBeInTheDocument();
  });

  it("says nothing is wrong on a fresh empty field, then asks for the text once it is left", async () => {
    render(<Harness format="image" />);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    await userEvent.click(
      screen.getByRole("textbox", { name: "Describe the image for people who cannot see it" }),
    );
    await userEvent.tab();
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Add alt text. It is required before review.",
    );
  });

  it("flags text that is too short, then clears the message once it is long enough", async () => {
    render(<Harness format="image" initial="Hi" />);
    const field = screen.getByRole("textbox", {
      name: "Describe the image for people who cannot see it",
    });
    expect(field).toBeInvalid();
    expect(screen.getByRole("alert")).toHaveTextContent("Write at least 5 characters.");
    await userEvent.type(field, " there");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(field).toBeValid();
  });

  it("gives audio a required transcript with its own minimum and limit", () => {
    render(<Harness format="audio" initial="short" />);
    const field = screen.getByRole("textbox", { name: "Transcript of the audio" });
    expect(field).toBeRequired();
    expect(field).toHaveAttribute("maxlength", "20000");
    expect(screen.getByRole("alert")).toHaveTextContent("Write at least 20 characters.");
  });

  it("is read-only once the campaign is locked", () => {
    render(<Harness format="audio" initial="x" disabled />);
    expect(screen.getByRole("textbox", { name: "Transcript of the audio" })).toBeDisabled();
  });
});
