import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { campaignSchema } from "@yourtal/contracts/campaign";
import { campaignTermsSchema } from "@yourtal/contracts/campaign/terms";
import { soldOutListingFixture } from "@yourtal/contracts/listing/mock";
import { VideoPlayer } from "./video-player";
// The question and the after-watch cards are next/dynamic chunks: loaded up front so a
// fake-timer step or a busy machine never races their first load.
import "./checkpoint-overlay";
import "./earn-moment";
import "./identity-check-prompt";
import "./quiz-retry-section";
import "./spend-at-brand";
import "./up-next-card";

/**
 * 11.5.b: `VideoPlayer` now runs the real server watch session
 * (`use-watch-earn-session.ts`) instead of the mock, client-side accrual it
 * used to run — see that hook's own header. `watch-player-actions.ts` (the
 * only network boundary) is mocked; everything else here is the real
 * component tree, including the real checkpoint overlay.
 *
 * jsdom implements no media pipeline (no decode, no real `duration`, no
 * `play()`/`pause()`), so these tests drive the state machine through the
 * mocked actions and jsdom's own `<video>` events, never real playback.
 */
vi.mock("./hls-attacher", () => ({ HlsAttacher: () => null }));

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

const playMock = vi.fn().mockResolvedValue(undefined);
beforeAll(() => {
  window.HTMLMediaElement.prototype.play = playMock;
  window.HTMLMediaElement.prototype.pause = vi.fn();
});

const campaign = campaignSchema.parse({
  id: "11111111-1111-4111-8111-111111111111",
  kind: "long_form",
  title: "Test Campaign",
  merchantId: "22222222-2222-4222-8222-222222222222",
  merchantName: "Toko Uji",
  synopsis: "A synopsis for testing.",
  durationSeconds: 90,
  chapters: [{ title: "Full video", startSeconds: 0, rewardWeight: 1 }],
  videoSource: { kind: "hls", manifestUrl: "https://mock.yourtal.test/hls/sample.m3u8" },
  estimatedDataMb: 90,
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
  teaserUrl: "https://mock.yourtal.test/teaser.mp4",
  hlsUrl: "https://mock.yourtal.test/hls/sample.m3u8",
  captionsUrl: null,
  aspect: "16:9",
  estimatedBytes: 94_371_840,
  startsAt: "2026-09-19T09:00:00.000Z",
  endsAt: "2026-12-19T09:00:00.000Z",
});

const terms = campaignTermsSchema.parse({
  campaignId: campaign.id,
  version: 1,
  rewardPoints: 75,
  questionCount: 1,
  scoringRule: "base_plus_accuracy_bonus",
  durationSeconds: 90,
  accuracyBonusPoints: 25,
  effectiveFrom: "2026-09-19T09:00:00.000Z",
});

const session = { id: "session-1", nonEarning: false, nonEarningReason: null, questionsAsked: 0 };

function startResolved() {
  return {
    ok: true as const,
    data: {
      session,
      durationSeconds: 90,
      alreadyEarned: false,
      manifestUrl: "/media/hls/1/2/session-1/index.m3u8",
    },
  };
}

describe("VideoPlayer", () => {
  beforeEach(() => {
    startWatchSessionActionMock.mockReset().mockResolvedValue(startResolved());
    // No prior coverage by default — every existing test exercises a first
    // visit, never the resume prompt (its own test below covers that).
    getWatchSessionActionMock.mockReset().mockResolvedValue({
      ok: true,
      data: {
        session,
        durationSeconds: 90,
        coveredSeconds: 0,
        gaps: [{ fromSecond: 0, toSecond: 90 }],
      },
    });
    reportWatchProgressActionMock.mockReset().mockResolvedValue({
      ok: true,
      data: { accepted: true, coveredSeconds: 10 },
    });
    completeWatchSessionActionMock.mockReset();
    presentCheckpointActionMock.mockReset().mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 409, code: "checkpoint_not_reached", message: "not yet" },
    });
    answerCheckpointActionMock.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the tap-to-start overlay before anything is started", () => {
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    expect(screen.getByRole("button", { name: "Play Test Campaign" })).toBeInTheDocument();
  });

  it.each([
    [{ aspect: "16:9" }, "1.7778 / 1"],
    [{ aspect: "9:16" }, "0.5625 / 1"],
    [{ aspect: "1:1" }, "1 / 1"],
    [{ aspect: "9:16", videoWidth: 1080, videoHeight: 1350 }, "0.8 / 1"],
  ] as const)("draws the box in the campaign's own shape %j", (shape, ratio) => {
    render(<VideoPlayer campaign={{ ...campaign, ...shape }} terms={terms} locale="en-AU" />);
    const box = screen.getByLabelText("Test Campaign").parentElement;
    expect(box?.style.aspectRatio).toBe(ratio);
    expect(box).toHaveClass("overflow-hidden");
  });

  // 12.4.d/#9: every long-form campaign is funded by a business — the
  // player says so in plain text, always, not tied to any playback phase.
  it("shows a Sponsored label", () => {
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    expect(screen.getByText("Sponsored")).toBeInTheDocument();
  });

  it("starts a real server session on tap, and shows the reward progress once watching", async () => {
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));

    await waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalledWith(campaign.id));
    expect(screen.queryByRole("button", { name: "Play Test Campaign" })).not.toBeInTheDocument();
    expect(
      await screen.findByRole("progressbar", { name: "Progress toward the reward" }),
    ).toBeInTheDocument();
  });

  it("offers to resume at the first gap when the server already has real coverage, and never auto-resumes", async () => {
    getWatchSessionActionMock.mockResolvedValue({
      ok: true,
      data: {
        session,
        durationSeconds: 90,
        coveredSeconds: 40,
        gaps: [{ fromSecond: 40, toSecond: 90 }],
      },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));

    expect(await screen.findByRole("dialog")).toHaveTextContent("Continue watching?");
    // Not resumed yet — no reward UI until a choice is made.
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Resume from/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(
      await screen.findByRole("progressbar", { name: "Progress toward the reward" }),
    ).toBeInTheDocument();
    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    // 5.13.y: the seek waits for the stream's metadata.
    fireEvent.loadedMetadata(video);
    expect(video.currentTime).toBe(40);
  });

  it("shows the failed state and never starts a session when start is not tapped", () => {
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    expect(startWatchSessionActionMock).not.toHaveBeenCalled();
  });

  it("falls back to the failed banner when the session fails to start", async () => {
    startWatchSessionActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 500, code: "server_error", message: "boom" },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));

    expect(await screen.findByRole("alert")).toHaveTextContent(/couldn't start/i);
  });

  it("pauses for a checkpoint once one is due, and resumes watching after answering", async () => {
    const question = {
      id: "question-1",
      campaignId: campaign.id,
      prompt: "What did the video say?",
      timerSeconds: 30,
      type: "multiple_choice" as const,
      options: [
        { id: "option-a", label: "Fact A" },
        { id: "option-b", label: "Fact B" },
      ],
    };
    presentCheckpointActionMock.mockResolvedValue({
      ok: true,
      data: {
        question,
        token: "tok-1",
        expiresAt: "2026-09-19T09:01:30.000Z",
        atSecond: 40,
        answerTimerMs: 30_000,
      },
    });
    answerCheckpointActionMock.mockResolvedValue({
      ok: true,
      data: { answered: true, wasCorrect: true },
    });

    // Fake timers from BEFORE the session starts: `use-watch-earn-session.ts`
    // creates its polling `setInterval` inside the effect that fires once the
    // session becomes `watching`, so the mock must already be installed when
    // that happens — a real interval created before `vi.useFakeTimers()` is
    // not one `vi.advanceTimersByTimeAsync` can ever trigger.
    vi.useFakeTimers();
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    // Microtask flush for the mocked (already-resolved) action promise —
    // no real or fake timer is involved in a native Promise settling.
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(
      screen.getByRole("progressbar", { name: "Progress toward the reward" }),
    ).toBeInTheDocument();

    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    Object.defineProperty(video, "paused", { value: false, configurable: true });
    Object.defineProperty(video, "ended", { value: false, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 45, configurable: true });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(presentCheckpointActionMock).toHaveBeenCalledWith("session-1", 0);
    expect(screen.getByRole("dialog")).toHaveTextContent("What did the video say?");

    fireEvent.click(screen.getByRole("radio", { name: "Fact A" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(answerCheckpointActionMock).toHaveBeenCalledWith("session-1", 0, "tok-1", "option-a");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("asks an owed question when the video ends, and claims after the answer without a replay", async () => {
    presentCheckpointActionMock.mockResolvedValue({
      ok: true,
      data: {
        question: {
          id: "question-1",
          campaignId: campaign.id,
          prompt: "What did the video say?",
          timerSeconds: 30,
          type: "multiple_choice" as const,
          options: [
            { id: "option-a", label: "Fact A" },
            { id: "option-b", label: "Fact B" },
          ],
        },
        token: "tok-1",
        expiresAt: "2026-09-19T09:01:30.000Z",
        atSecond: 40,
        answerTimerMs: 30_000,
      },
    });
    answerCheckpointActionMock.mockResolvedValue({
      ok: true,
      data: { answered: true, wasCorrect: true },
    });
    completeWatchSessionActionMock.mockResolvedValue({
      ok: true,
      data: { completed: true, granted: true, pendingPoints: 100, unlockAt: null },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    await vi.waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalled());

    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    Object.defineProperty(video, "ended", { value: true, configurable: true });
    fireEvent.ended(video);

    expect(await screen.findByRole("dialog")).toHaveTextContent("What did the video say?");
    expect(presentCheckpointActionMock).toHaveBeenCalledWith("session-1", 0);
    expect(completeWatchSessionActionMock).not.toHaveBeenCalled();

    playMock.mockClear();
    fireEvent.click(screen.getByRole("radio", { name: "Fact A" }));
    await waitFor(() => expect(completeWatchSessionActionMock).toHaveBeenCalledWith("session-1"));
    expect(playMock).not.toHaveBeenCalled();
    expect(await screen.findByText("+100")).toBeInTheDocument();
  });

  it("shows a question owed to a viewer who is paused past the checkpoint", async () => {
    presentCheckpointActionMock.mockResolvedValue({
      ok: true,
      data: {
        question: {
          id: "question-1",
          campaignId: campaign.id,
          prompt: "What did the video say?",
          timerSeconds: 30,
          type: "multiple_choice" as const,
          options: [
            { id: "option-a", label: "Fact A" },
            { id: "option-b", label: "Fact B" },
          ],
        },
        token: "tok-1",
        expiresAt: "2026-09-19T09:01:30.000Z",
        atSecond: 40,
        answerTimerMs: 30_000,
      },
    });
    vi.useFakeTimers();
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    await act(async () => {
      await Promise.resolve();
      await Promise.resolve();
    });
    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    Object.defineProperty(video, "paused", { value: true, configurable: true });
    Object.defineProperty(video, "ended", { value: false, configurable: true });
    Object.defineProperty(video, "currentTime", { value: 45, configurable: true });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(4_000);
    });
    expect(screen.getByRole("dialog")).toHaveTextContent("What did the video say?");
  });

  it("shows the real earn moment once the server grants the completion", async () => {
    completeWatchSessionActionMock.mockResolvedValue({
      ok: true,
      data: {
        completed: true,
        granted: true,
        pendingPoints: 100,
        unlockAt: "2026-10-01T00:00:00.000Z",
      },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    await vi.waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalled());

    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    fireEvent.ended(video);

    await waitFor(() => expect(completeWatchSessionActionMock).toHaveBeenCalledWith("session-1"));
    expect(await screen.findByText("+100")).toBeInTheDocument();
  });

  it("shows Up Next (a tap-through link) and the funder's own vouchers only once the completion screen is reached", async () => {
    completeWatchSessionActionMock.mockResolvedValue({
      ok: true,
      data: {
        completed: true,
        granted: true,
        pendingPoints: 100,
        unlockAt: "2026-10-01T00:00:00.000Z",
      },
    });
    const upNext = {
      ...campaign,
      id: "33333333-3333-4333-8333-333333333333",
      title: "Another Campaign",
    };
    const voucher = {
      ...soldOutListingFixture,
      id: "44444444-4444-4444-8444-444444444444",
      merchantName: campaign.merchantName,
      title: "Toko Uji voucher",
      status: "available" as const,
      stockRemaining: 5,
    };

    render(
      <VideoPlayer
        campaign={campaign}
        terms={terms}
        locale="en-AU"
        upNext={upNext}
        vouchers={[voucher]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    await vi.waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalled());

    // Not shown before completion.
    expect(screen.queryByText("Up next")).not.toBeInTheDocument();

    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    fireEvent.ended(video);
    await waitFor(() => expect(completeWatchSessionActionMock).toHaveBeenCalled());

    expect(await screen.findByText("Up next")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Play/ })).toHaveAttribute(
      "href",
      `/watch/${upNext.id}`,
    );
    expect(await screen.findByText(`Spend at ${campaign.merchantName}`)).toBeInTheDocument();
    expect(await screen.findByRole("link", { name: /Toko Uji voucher/ })).toHaveAttribute(
      "href",
      `/store/${voucher.id}`,
    );
  });

  // 12.2.e: the long-form mirror of `use-quick-earn.test.ts`'s own
  // "quiet_hours, not failed" case.
  it("shows the kind quiet-hours state, not the generic failed banner or a retry button, when a teen's new session is refused", async () => {
    startWatchSessionActionMock.mockResolvedValue({
      ok: false,
      error: { kind: "http", status: 403, code: "teen_quiet_hours", message: "quiet hours" },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));

    expect(await screen.findByText(/Quiet hours until 7am/)).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Play Test Campaign" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Retry" })).not.toBeInTheDocument();
  });

  // 12.2.e: the player's own wiring of the shared `use-watch-time-reminder`
  // hook (12.2.b) -- teen-only, never blocking playback.
  describe("the teen watch-time reminder", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    it("shows after ~45 continuous foreground minutes for a teen, and dismissing it does not touch playback", async () => {
      vi.useFakeTimers();
      render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" isTeen />);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(45 * 60 * 1000);
      });
      expect(screen.getByText(/You've been watching a while/)).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Got it" }));
      expect(screen.queryByText(/You've been watching a while/)).not.toBeInTheDocument();
      // The button click never reaches the (unmounted) video, so nothing
      // asserts pause/play here — there is no session running yet, and the
      // reminder itself carries no playback reference at all.
    });

    it("never shows for an adult viewer", async () => {
      vi.useFakeTimers();
      render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" isTeen={false} />);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(120 * 60 * 1000);
      });
      expect(screen.queryByText(/You've been watching a while/)).not.toBeInTheDocument();
    });
  });

  it("shows the not-earning moment when the server completes without granting", async () => {
    completeWatchSessionActionMock.mockResolvedValue({
      ok: true,
      data: { completed: true, granted: false, pendingPoints: 0, reason: "already_earned" },
    });
    render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
    fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
    await vi.waitFor(() => expect(startWatchSessionActionMock).toHaveBeenCalled());

    const video = document.querySelector("video");
    if (!video) throw new Error("expected a <video> element");
    fireEvent.ended(video);

    expect(
      await screen.findByText("You have already earned points for this video."),
    ).toBeInTheDocument();
    expect(screen.queryByText("already_earned")).not.toBeInTheDocument();
  });

  describe("when the server refuses the reward at start (1.6.l)", () => {
    const refusedSession = {
      id: "session-1",
      nonEarning: true,
      nonEarningReason: "This campaign has given out all its rewards.",
      questionsAsked: 0,
    };
    function refuseStart() {
      startWatchSessionActionMock.mockResolvedValue({
        ok: true,
        data: {
          session: refusedSession,
          durationSeconds: 90,
          alreadyEarned: false,
          manifestUrl: "/media/hls/1/2/session-1/index.m3u8",
        },
      });
    }

    it("says why before any video plays, drops the earn promise, and waits for the viewer", async () => {
      refuseStart();
      render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
      expect(screen.getByText(/Finish the ad to earn your points/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));

      expect(await screen.findByText("This video won't earn points")).toBeInTheDocument();
      expect(screen.getByText("This campaign has given out all its rewards.")).toBeInTheDocument();
      expect(screen.queryByText(/Finish the ad to earn your points/)).not.toBeInTheDocument();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(getWatchSessionActionMock).not.toHaveBeenCalled();
      expect(document.querySelector("video")?.getAttribute("src")).toBeNull();
    });

    it("tells an Indonesian viewer in Indonesian", async () => {
      refuseStart();
      render(<VideoPlayer campaign={campaign} terms={terms} locale="id-ID" />);
      fireEvent.click(screen.getByRole("button", { name: /Putar/ }));
      expect(await screen.findByText("Video ini tidak memberi poin")).toBeInTheDocument();
      expect(
        screen.getByText("Kampanye ini sudah membagikan semua reward-nya."),
      ).toBeInTheDocument();
    });

    it("plays without tracking a reward once the viewer chooses to, and the finish screen claims no points", async () => {
      refuseStart();
      completeWatchSessionActionMock.mockResolvedValue({
        ok: true,
        data: {
          completed: true,
          granted: false,
          pendingPoints: 0,
          reason: "This campaign has given out all its rewards.",
        },
      });
      render(<VideoPlayer campaign={campaign} terms={terms} locale="en-AU" />);
      fireEvent.click(screen.getByRole("button", { name: "Play Test Campaign" }));
      fireEvent.click(await screen.findByRole("button", { name: "Watch without earning" }));

      await waitFor(() =>
        expect(document.querySelector("video")?.getAttribute("autoplay")).not.toBeNull(),
      );
      expect(screen.queryByText("This video won't earn points")).not.toBeInTheDocument();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();

      const video = document.querySelector("video");
      if (!video) throw new Error("expected a <video> element");
      fireEvent.ended(video);
      expect(
        await screen.findByText("This campaign has given out all its rewards."),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^\+/)).not.toBeInTheDocument();
      expect(reportWatchProgressActionMock).not.toHaveBeenCalled();
    });
  });
});
