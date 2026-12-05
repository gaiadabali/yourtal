import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { StudioIntlProvider } from "../studio-test-i18n";
import type { CampaignVideoUpload } from "./campaign-draft";
import { CampaignEditorUpload } from "./campaign-editor-upload";
import { CampaignEditorMediaPreview } from "./campaign-editor-media-preview";
import * as checks from "./media-file-checks";
import { uploadCampaignVideo } from "./media-upload-client";

vi.mock("./media-upload-client", () => ({ uploadCampaignVideo: vi.fn() }));

// jsdom cannot decode pictures or audio, so the file-reading step is stubbed; the type and size
// step (`quickFileCheck`) stays real.
vi.mock("./media-file-checks", async (importOriginal) => ({
  ...(await importOriginal<typeof checks>()),
  deepFileCheck: vi.fn().mockResolvedValue(null),
}));

function Harness({ format, isLiveMode = true }: { format: AdFormat; isLiveMode?: boolean }) {
  const [video, setVideo] = useState<CampaignVideoUpload>({
    fileName: null,
    status: "idle",
    progressPercent: 0,
  });
  return (
    <StudioIntlProvider>
      <CampaignEditorUpload
        video={video}
        onChange={setVideo}
        format={format}
        businessId="00000000-0000-4000-8000-000000000601"
        campaignId="00000000-0000-4000-8000-000000000701"
        teaserStartSeconds={0}
        isLiveMode={isLiveMode}
      />
    </StudioIntlProvider>
  );
}

async function choose(label: string, file: File) {
  const input = screen.getByLabelText(label);
  await act(async () => {
    fireEvent.change(input, { target: { files: [file] } });
    // Let the file-reading step settle inside act.
    await Promise.resolve();
  });
}

beforeEach(() => {
  vi.mocked(uploadCampaignVideo).mockReset();
  vi.mocked(checks.deepFileCheck).mockReset().mockResolvedValue(null);
});

describe("CampaignEditorUpload by format", () => {
  it("takes only the image types, with its own label, hint and empty state", () => {
    render(<Harness format="image" />);
    const input = screen.getByLabelText("Image file");
    expect(input).toHaveAttribute("accept", "image/jpeg,image/png,image/webp");
    expect(screen.getByText("No image uploaded yet")).toBeInTheDocument();
    expect(screen.getByText(/up to 10 MB.*at least 600 pixels/)).toBeInTheDocument();
  });

  it("takes only the audio types, with its own label and hint", () => {
    render(<Harness format="audio" />);
    expect(screen.getByLabelText("Audio file")).toHaveAttribute(
      "accept",
      "audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav",
    );
    expect(screen.getByText(/10 to 300 seconds, up to 100 MB/)).toBeInTheDocument();
  });

  it("uploads an image that passes the checks", async () => {
    render(<Harness format="image" />);
    const picture = new File(["px"], "offer.png", { type: "image/png" });
    await choose("Image file", picture);
    await waitFor(() =>
      expect(uploadCampaignVideo).toHaveBeenCalledWith(expect.objectContaining({ file: picture })),
    );
  });

  it("refuses a picture that is too small before any byte uploads", async () => {
    vi.mocked(checks.deepFileCheck).mockResolvedValue("image_too_small");
    render(<Harness format="image" />);
    await choose("Image file", new File(["px"], "tiny.png", { type: "image/png" }));

    expect(
      await screen.findByText(/The image's shorter side must be at least 600 pixels\./),
    ).toBeInTheDocument();
    expect(uploadCampaignVideo).not.toHaveBeenCalled();
  });

  it("refuses an audio clip that is too long or too short, with the limit in the message", async () => {
    vi.mocked(checks.deepFileCheck).mockResolvedValueOnce("audio_too_long");
    render(<Harness format="audio" />);
    await choose("Audio file", new File(["a"], "talk.mp3", { type: "audio/mpeg" }));
    expect(await screen.findByText(/at most 300 seconds long/)).toBeInTheDocument();

    vi.mocked(checks.deepFileCheck).mockResolvedValueOnce("audio_too_short");
    await choose("Audio file", new File(["a"], "blip.mp3", { type: "audio/mpeg" }));
    expect(await screen.findByText(/at least 10 seconds long/)).toBeInTheDocument();
    expect(uploadCampaignVideo).not.toHaveBeenCalled();
  });

  it("refuses an unsupported type, and a file of another format, without reading it", async () => {
    render(<Harness format="image" />);
    await choose("Image file", new File(["x"], "doc.pdf", { type: "application/pdf" }));
    expect(await screen.findByText(/That file type isn't supported\./)).toBeInTheDocument();

    await choose("Image file", new File(["x"], "talk.mp3", { type: "audio/mpeg" }));
    expect(await screen.findByText(/doesn't match this campaign's format/)).toBeInTheDocument();
    expect(checks.deepFileCheck).not.toHaveBeenCalled();
    expect(uploadCampaignVideo).not.toHaveBeenCalled();
  });

  it("refuses an image over 10 MB by size alone", async () => {
    render(<Harness format="image" />);
    const big = new File(["x"], "huge.jpg", { type: "image/jpeg" });
    Object.defineProperty(big, "size", { value: 10 * 1024 * 1024 + 1 });
    await choose("Image file", big);
    expect(
      await screen.findByText(/Images can be up to 10 MB and audio up to 100 MB/),
    ).toBeInTheDocument();
    expect(uploadCampaignVideo).not.toHaveBeenCalled();
  });

  it("keeps the video path unchanged: no file reading, upload starts at once", async () => {
    render(<Harness format="video" />);
    const clip = new File(["v"], "launch.mp4", { type: "video/mp4" });
    await choose("Video file", clip);
    expect(uploadCampaignVideo).toHaveBeenCalledWith(expect.objectContaining({ file: clip }));
    expect(checks.deepFileCheck).not.toHaveBeenCalled();
  });
});

describe("CampaignEditorMediaPreview", () => {
  const ready: CampaignVideoUpload = {
    fileName: "offer.png",
    status: "ready",
    progressPercent: 100,
    mediaUrl: "https://media.test/offer.webp",
    imageWidth: 1600,
    imageHeight: 900,
  };

  function show(props: Parameters<typeof CampaignEditorMediaPreview>[0]) {
    return render(
      <StudioIntlProvider>
        <CampaignEditorMediaPreview {...props} />
      </StudioIntlProvider>,
    );
  }

  it("shows the processed image with its alt text and size", () => {
    show({ format: "image", video: ready, altText: "Two coffees on a table", transcript: "" });
    const image = screen.getByRole("img", { name: "Two coffees on a table" });
    expect(image).toHaveAttribute("src", "https://media.test/offer.webp");
    expect(screen.getByText("1600 × 900 pixels")).toBeInTheDocument();
  });

  it("shows an audio player, and nudges for the transcript while it is empty", () => {
    show({
      format: "audio",
      video: { ...ready, mediaUrl: "https://media.test/talk.mp3" },
      altText: "",
      transcript: "",
    });
    expect(document.querySelector("audio")).toHaveAttribute("src", "https://media.test/talk.mp3");
    expect(screen.getByText(/Add a transcript below/)).toBeInTheDocument();
  });

  it("shows nothing before the file is ready, and nothing for a video", () => {
    const { container, rerender } = show({
      format: "image",
      video: { ...ready, status: "processing" },
      altText: "",
      transcript: "",
    });
    expect(container).toBeEmptyDOMElement();
    rerender(
      <StudioIntlProvider>
        <CampaignEditorMediaPreview format="video" video={ready} altText="" transcript="" />
      </StudioIntlProvider>,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
