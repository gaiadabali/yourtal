import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { campaignSchema } from "@yourtal/contracts/campaign";
import { campaignTermsSchema } from "@yourtal/contracts/campaign/terms";
import { StaticAdPlayer } from "./static-ad-player";

/**
 * The image and audio ad player runs the same real server session as the
 * video player; `watch-player-actions.ts` is the only mocked boundary.
 * jsdom has no media pipeline, so audio is driven through `<audio>` events and
 * the image through the real `ImageViewClock` on fake timers.
 */
const {
  startWatchSessionActionMock,
  getWatchSessionActionMock,
  reportWatchProgressActionMock,
  completeWatchSessionActionMock,
  presentCheckpointActionMock,
  answerCheckpointActionMock,
} = vi.hoisted(() => ({
  startWatchSessionActionMock: vi.fn(),
  getWatchSessionActionMock: vi.fn(),
  reportWatchProgressActionMock: vi.fn(),
  completeWatchSessionActionMock: vi.fn(),
  presentCheckpointActionMock: vi.fn(),
  answerCheckpointActionMock: vi.fn(),
}));
vi.mock("./watch-player-actions", () => ({
  startWatchSessionAction: startWatchSessionActionMock,
  getWatchSessionAction: getWatchSessionActionMock,
  reportWatchProgressAction: reportWatchProgressActionMock,
  completeWatchSessionAction: completeWatchSessionActionMock,
  presentCheckpointAction: presentCheckpointActionMock,
  answerCheckpointAction: answerCheckpointActionMock,
}));

beforeAll(() => {
  window.HTMLMediaElement.prototype.play = vi.fn().mockResolvedValue(undefined);
  window.HTMLMediaElement.prototype.pause = vi.fn();
  window.HTMLMediaElement.prototype.load = vi.fn();
});

const base = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "long_form",
  title: "Test Ad",
  merchantId: "22222222-2222-4222-8222-222222222222",
  merchantName: "Toko Uji",
  synopsis: "A synopsis for testing.",
  chapters: [{ title: "Full", startSeconds: 0, rewardWeight: 1 }],
  estimatedDataMb: 1,
  rewardPoints: 100,
  questionCount: 1,
  scoringRule: "base_plus_accuracy_bonus",
  status: "active",
  publishedAt: "2026-09-19T09:00:00.000Z",
  businessId: "22222222-2222-4222-8222-222222222222",
  region: "AU",
  audience: "all_ages",
  contentCategory: "food-and-drink",
  posterUrl: "https://mock.yourtal.test/poster.jpg",
  teaserUrl: "https://mock.yourtal.test/poster.jpg",
  captionsUrl: null,
  aspect: "16:9",
  estimatedBytes: 100_000,
  startsAt: "2026-09-19T09:00:00.000Z",
  endsAt: "2026-12-19T09:00:00.000Z",
};

const imageCampaign = campaignSchema.parse({
  ...base,
  format: "image",
  durationSeconds: 6,
  mediaUrl: "https://mock.yourtal.test/ad.png",
  hlsUrl: "https://mock.yourtal.test/ad.png",
  videoSource: { kind: "hls", manifestUrl: "https://mock.yourtal.test/ad.png" },
  altText: "A latte on a wooden table",
  imageWidth: 1200,
  imageHeight: 800,
});

const audioCampaign = campaignSchema.parse({
  ...base,
  format: "audio",
  durationSeconds: 30,
  mediaUrl: "https://mock.yourtal.test/ad.mp3",
  hlsUrl: "https://mock.yourtal.test/ad.mp3",
  videoSource: { kind: "hls", manifestUrl: "https://mock.yourtal.test/ad.mp3" },
  transcript: "Welcome to Toko Uji, where the coffee is fresh and the welcome is warm.",
});

function termsFor(campaign: { id: string; durationSeconds: number }) {
  return campaignTermsSchema.parse({
    campaignId: campaign.id,
    version: 1,
    rewardPoints: 75,
    questionCount: 1,
    scoringRule: "base_plus_accuracy_bonus",
    durationSeconds: campaign.durationSeconds,
    accuracyBonusPoints: 25,
    effectiveFrom: "2026-09-19T09:00:00.000Z",
  });
}

const session = { id: "session-1", nonEarning: false, nonEarningReason: null, questionsAsked: 0 };

const question = {
  id: "question-1",
  campaignId: base.id,
  prompt: "What did the ad offer?",
  timerSeconds: 30,
  type: "multiple_choice" as const,
  options: [
    { id: "option-a", label: "Fresh coffee" },
    { id: "option-b", label: "Old tea" },
  ],
};

function startResolved(durationSeconds: number, manifestUrl: string, format: "image" | "audio") {
  return {
    ok: true as const,
    data: {
      session,
      durationSeconds,
      alreadyEarned: false,
      manifestUrl,
      format,
      questionsExpected: 1,
      questionPlacement: "end_quiz" as const,
    },
  };
}

async function flush() {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

describe("StaticAdPlayer", () => {
  beforeEach(() => {
    getWatchSessionActionMock.mockReset().mockResolvedValue({
      ok: true,
      data: {
        session,
        durationSeconds: 6,
        coveredSeconds: 0,
        gaps: [{ fromSecond: 0, toSecond: 6 }],
        questionsExpected: 1,
        questionPlacement: "end_quiz",
      },
    });
    reportWatchProgressActionMock
      .mockReset()
      .mockResolvedValue({ ok: true, data: { accepted: true, coveredSeconds: 6 } });
    presentCheckpointActionMock.mockReset().mockResolvedValue({
      ok: true,
      data: {
        question,
        token: "tok-1",
        expiresAt: "2026-09-19T09:01:30.000Z",
        atSecond: 6,
        answerTimerMs: 30_000,
      },
    });
    answerCheckpointActionMock
      .mockReset()
      .mockResolvedValue({ ok: true, data: { answered: true, wasCorrect: true } });
    completeWatchSessionActionMock.mockReset().mockResolvedValue({
      ok: true,
      data: { completed: true, granted: true, pendingPoints: 100, unlockAt: null },
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe("image", () => {
    beforeEach(() => {
      startWatchSessionActionMock
        .mockReset()
        .mockResolvedValue(startResolved(6, "https://mock.yourtal.test/ad.png", "image"));
    });

    function renderImage() {
      return render(
        <StaticAdPlayer campaign={imageCampaign} terms={termsFor(imageCampaign)} locale="en-AU" />,
      );
    }

    it("shows the picture with its alt text, the Sponsored label and a start button, and nothing counts yet", () => {
      renderImage();
      expect(screen.getByAltText("A latte on a wooden table")).toBeInTheDocument();
      expect(screen.getByText("Sponsored")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "View Test Ad" })).toBeInTheDocument();
      expect(screen.queryByRole("timer")).not.toBeInTheDocument();
      expect(startWatchSessionActionMock).not.toHaveBeenCalled();
    });

    it("sizes the box from the image's own dimensions and never past them", () => {
      const { container } = renderImage();
      const box = container.querySelector("img")?.parentElement;
      expect(box).toHaveStyle({ aspectRatio: "1200 / 800", maxWidth: "1200px" });
      expect(container.querySelector("img")).toHaveAttribute("sizes");
    });

    it("holds Continue until the minimum time has really passed, then asks the quiz and claims", async () => {
      vi.useFakeTimers();
      renderImage();
      fireEvent.click(screen.getByRole("button", { name: "View Test Ad" }));
      await flush();

      const img = screen.getByAltText("A latte on a wooden table");
      // Nothing is timed until the picture has actually loaded.
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_000);
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

      fireEvent.load(img);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(3_000);
      });
      expect(screen.getByRole("timer")).toHaveTextContent(/Keep viewing: \d s/);
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

      await act(async () => {
        await vi.advanceTimersByTimeAsync(4_000);
      });
      const cont = screen.getByRole("button", { name: "Continue" });
      expect(cont).toBeEnabled();
      // The quiz waits for Continue; it does not pop up by itself.
      expect(presentCheckpointActionMock).not.toHaveBeenCalled();

      fireEvent.click(cont);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(presentCheckpointActionMock).toHaveBeenCalledWith("session-1", 0);
      expect(screen.getByRole("dialog")).toHaveTextContent("What did the ad offer?");

      fireEvent.click(screen.getByRole("radio", { name: "Fresh coffee" }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(50);
      });
      expect(answerCheckpointActionMock).toHaveBeenCalledWith("session-1", 0, "tok-1", "option-a");
      expect(completeWatchSessionActionMock).toHaveBeenCalledWith("session-1");
      expect(reportWatchProgressActionMock).toHaveBeenCalled();
    });

    it("does not count time while the tab is hidden", async () => {
      vi.useFakeTimers();
      renderImage();
      fireEvent.click(screen.getByRole("button", { name: "View Test Ad" }));
      await flush();
      fireEvent.load(screen.getByAltText("A latte on a wooden table"));

      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(20_000);
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeDisabled();

      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      fireEvent(document, new Event("visibilitychange"));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(7_000);
      });
      expect(screen.getByRole("button", { name: "Continue" })).toBeEnabled();
    });

    it("tells the viewer a refused reward before anything counts", async () => {
      startWatchSessionActionMock.mockResolvedValue({
        ok: true,
        data: {
          ...startResolved(6, "https://mock.yourtal.test/ad.png", "image").data,
          session: {
            ...session,
            nonEarning: true,
            nonEarningReason: "This campaign has given out all its rewards.",
          },
        },
      });
      renderImage();
      fireEvent.click(screen.getByRole("button", { name: "View Test Ad" }));
      expect(await screen.findByText("This image won't earn points")).toBeInTheDocument();
      expect(screen.getByText(/You can still view it/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "View without earning" })).toBeInTheDocument();
    });

    it("falls back to the failed banner when the session cannot start", async () => {
      startWatchSessionActionMock.mockResolvedValue({
        ok: false,
        error: { kind: "http", status: 500, code: "server_error", message: "boom" },
      });
      renderImage();
      fireEvent.click(screen.getByRole("button", { name: "View Test Ad" }));
      expect(await screen.findByRole("alert")).toHaveTextContent(
        "This image couldn't open. Check your connection and try again.",
      );
    });
  });

  describe("audio", () => {
    beforeEach(() => {
      startWatchSessionActionMock
        .mockReset()
        .mockResolvedValue(startResolved(30, "https://mock.yourtal.test/ad.mp3", "audio"));
    });

    function renderAudio() {
      return render(
        <StaticAdPlayer campaign={audioCampaign} terms={termsFor(audioCampaign)} locale="en-AU" />,
      );
    }

    it("offers a real audio element only after start, never autoplaying, with the transcript always there", async () => {
      const { container } = renderAudio();
      const audio = container.querySelector("audio");
      if (!audio) throw new Error("expected an <audio> element");
      expect(audio).not.toHaveAttribute("src");
      expect(audio).not.toHaveAttribute("controls");
      expect(audio).not.toHaveAttribute("autoplay");
      expect(audio).toHaveAttribute("preload", "metadata");
      expect(screen.getByText("Transcript")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Listen to Test Ad" })).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Listen to Test Ad" }));
      await waitFor(() => expect(audio).toHaveAttribute("src", "https://mock.yourtal.test/ad.mp3"));
      expect(audio).toHaveAttribute("controls");
      expect(audio).not.toHaveAttribute("autoplay");
      expect(audio).toHaveAccessibleName("Audio ad: Test Ad");
      expect(screen.getByText("Listen to the end to continue.")).toBeInTheDocument();
    });

    it("opens the transcript from the keyboard-reachable disclosure", () => {
      const { container } = renderAudio();
      const details = container.querySelector("details");
      const summary = container.querySelector("summary");
      expect(details).not.toHaveAttribute("open");
      expect(summary).toHaveTextContent("Transcript");
      fireEvent.click(summary as HTMLElement);
      expect(details).toHaveAttribute("open");
      expect(screen.getByText(/Welcome to Toko Uji/)).toBeInTheDocument();
    });

    it("says so when an audio ad has no transcript", () => {
      render(
        <StaticAdPlayer
          campaign={{ ...audioCampaign, transcript: "" }}
          terms={termsFor(audioCampaign)}
          locale="en-AU"
        />,
      );
      expect(screen.getByText("No transcript is available for this audio.")).toBeInTheDocument();
    });

    it("asks the quiz when the clip ends, and claims after the answer", async () => {
      const { container } = renderAudio();
      fireEvent.click(screen.getByRole("button", { name: "Listen to Test Ad" }));
      await waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalled());
      await screen.findByText("Listen to the end to continue.");

      const audio = container.querySelector("audio");
      if (!audio) throw new Error("expected an <audio> element");
      // jsdom does not set `ended` itself; the hook reads it to carry on without a replay.
      Object.defineProperty(audio, "ended", { value: true, configurable: true });
      fireEvent.ended(audio);

      expect(await screen.findByRole("dialog")).toHaveTextContent("What did the ad offer?");
      fireEvent.click(screen.getByRole("radio", { name: "Fresh coffee" }));
      await waitFor(() => expect(completeWatchSessionActionMock).toHaveBeenCalledWith("session-1"));
    });
  });

  describe("copy says what the viewer is looking at, never video", () => {
    const CAPPED = "This campaign has given out all its rewards.";

    function startWith(
      format: "image" | "audio",
      reason: string,
      campaign: typeof imageCampaign,
      locale: "en-AU" | "id-ID" = "en-AU",
    ) {
      const manifestUrl = `https://mock.yourtal.test/ad.${format === "image" ? "png" : "mp3"}`;
      startWatchSessionActionMock.mockReset().mockResolvedValue({
        ok: true,
        data: {
          ...startResolved(6, manifestUrl, format).data,
          session: { ...session, nonEarning: true, nonEarningReason: reason },
        },
      });
      return render(
        <StaticAdPlayer campaign={campaign} terms={termsFor(campaign)} locale={locale} />,
      );
    }

    it("tells an image viewer who already earned that it was this image", async () => {
      const { container } = startWith("image", "already_earned", imageCampaign);
      fireEvent.click(screen.getByRole("button", { name: "View Test Ad" }));
      expect(
        await screen.findByText(
          "You've already earned the points for this image. You can view it again, but it won't earn more.",
        ),
      ).toBeInTheDocument();
      expect(container.textContent).not.toMatch(/video|watch/i);
    });

    it("says listen for audio whose rewards ran out, and never video", async () => {
      const { container } = startWith("audio", CAPPED, audioCampaign);
      fireEvent.click(screen.getByRole("button", { name: "Listen to Test Ad" }));
      expect(await screen.findByText("This audio won't earn points")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Listen without earning" })).toBeInTheDocument();
      expect(container.textContent).not.toMatch(/video|watch/i);
    });

    it("reads in Indonesian without the word video", async () => {
      startWith("audio", CAPPED, audioCampaign, "id-ID");
      fireEvent.click(screen.getByRole("button", { name: /Dengarkan Test Ad/ }));
      expect(await screen.findByText("Audio ini tidak memberi poin")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Dengarkan tanpa poin" })).toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/video|menonton|tonton/i);
    });
  });
});
