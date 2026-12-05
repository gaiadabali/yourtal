import "@testing-library/jest-dom/vitest";
import userEvent from "@testing-library/user-event";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { StudioIntlProvider } from "../studio-test-i18n";
import { CampaignNewPanel } from "./campaign-new-panel";

function renderPanel(onCreate = vi.fn(), onCancel = vi.fn()) {
  render(
    <StudioIntlProvider>
      <CampaignNewPanel onCreate={onCreate} onCancel={onCancel} />
    </StudioIntlProvider>,
  );
  return { onCreate, onCancel };
}

describe("CampaignNewPanel (the format picker)", () => {
  it("offers Video, Image and Audio as one radio group, Video first, each with its limits in the help line", () => {
    renderPanel();
    const formats = screen.getAllByRole("radio", { name: /^(Video|Image|Audio)$/ });
    expect(formats.map((radio) => radio.getAttribute("value"))).toEqual([
      "video",
      "image",
      "audio",
    ]);
    expect(screen.getByRole("radio", { name: "Video" })).toBeChecked();
    // The numbers come from the contract limits, not from the catalogue.
    expect(screen.getByText(/5 to 60 seconds.*up to 10 MB/)).toBeInTheDocument();
    expect(screen.getByText(/10 to 300 seconds.*up to 100 MB/)).toBeInTheDocument();
  });

  it("creates a standard video by default", async () => {
    const { onCreate } = renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledWith({
      format: "video",
      kind: "long_form",
      durationSeconds: 60,
    });
  });

  it("lets a video be a Short, and says a Short is up to 60 seconds", async () => {
    const { onCreate } = renderPanel();
    expect(screen.getByText(/Up to 60 seconds/)).toBeInTheDocument();
    await userEvent.click(screen.getByRole("radio", { name: "Short" }));
    await userEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledWith(
      expect.objectContaining({ format: "video", kind: "quick" }),
    );
  });

  it("hides the Short option for an image and shows a View time field in place of a length", async () => {
    const { onCreate } = renderPanel();
    await userEvent.click(screen.getByRole("radio", { name: "Image" }));

    expect(screen.queryByRole("radio", { name: "Short" })).not.toBeInTheDocument();
    const viewTime = screen.getByRole("spinbutton", { name: "View time (seconds)" });
    expect(viewTime).toHaveValue(8);

    await userEvent.clear(viewTime);
    await userEvent.type(viewTime, "20");
    await userEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledWith({
      format: "image",
      kind: "long_form",
      durationSeconds: 20,
    });
  });

  it("refuses a view time outside 5 to 60 seconds, and says why", async () => {
    const { onCreate } = renderPanel();
    await userEvent.click(screen.getByRole("radio", { name: "Image" }));
    const viewTime = screen.getByRole("spinbutton", { name: "View time (seconds)" });
    await userEvent.clear(viewTime);
    await userEvent.type(viewTime, "3");

    expect(screen.getByRole("alert")).toHaveTextContent("Enter a whole number from 5 to 60.");
    const create = screen.getByRole("button", { name: "Create campaign" });
    expect(create).toBeDisabled();
    await userEvent.click(create);
    expect(onCreate).not.toHaveBeenCalled();
  });

  it("asks audio for its intended length, 10 to 300 seconds, and never offers a Short", async () => {
    const { onCreate } = renderPanel();
    await userEvent.click(screen.getByRole("radio", { name: "Audio" }));

    expect(screen.queryByRole("radio", { name: "Short" })).not.toBeInTheDocument();
    const length = screen.getByRole("spinbutton", { name: "Intended length (seconds)" });
    await userEvent.clear(length);
    await userEvent.type(length, "120");
    await userEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledWith({
      format: "audio",
      kind: "long_form",
      durationSeconds: 120,
    });
  });

  it("drops a chosen Short when the author switches to an image", async () => {
    const { onCreate } = renderPanel();
    await userEvent.click(screen.getByRole("radio", { name: "Short" }));
    await userEvent.click(screen.getByRole("radio", { name: "Image" }));
    await userEvent.click(screen.getByRole("button", { name: "Create campaign" }));
    expect(onCreate).toHaveBeenCalledWith(expect.objectContaining({ kind: "long_form" }));
  });

  it("cancels without creating", async () => {
    const { onCreate, onCancel } = renderPanel();
    await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onCancel).toHaveBeenCalled();
    expect(onCreate).not.toHaveBeenCalled();
  });
});
