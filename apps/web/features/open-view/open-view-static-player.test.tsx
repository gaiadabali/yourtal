import "@testing-library/jest-dom/vitest";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render, screen } from "@testing-library/react";
import { longMerchantNameCampaignFixture } from "@yourtal/contracts/campaign/mock";
import { publicLocaleConfig } from "@/features/public/public-locale";
import { computeOpenViewCopy } from "./open-view-copy";
import { OpenViewStaticPlayer } from "./open-view-static-player";

const reportMock = vi.hoisted(() => vi.fn<(...args: unknown[]) => void>());
vi.mock("./open-view-session-client", () => ({ reportOpenViewProgress: reportMock }));

const BASE = {
  campaignId: longMerchantNameCampaignFixture.id,
  title: "Behind the roast",
  posterUrl: "https://cdn.example.com/poster.jpg",
  sessionId: "session-1",
  locale: "en-AU" as const,
};

function copy(format: "image" | "audio") {
  return computeOpenViewCopy(
    { ...longMerchantNameCampaignFixture, format },
    0,
    publicLocaleConfig("au"),
  );
}

describe("OpenViewStaticPlayer", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    reportMock.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows an image with its alt text and no reward claim", () => {
    render(
      <OpenViewStaticPlayer
        {...BASE}
        format="image"
        src="/media/hls/img.jpg"
        altText="A barista pouring coffee"
        transcript={null}
        durationSeconds={8}
        copy={copy("image")}
      />,
    );
    expect(screen.getByRole("img", { name: "A barista pouring coffee" })).toHaveAttribute(
      "src",
      "/media/hls/img.jpg",
    );
    expect(screen.queryByText(/video/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(/without an account/i).length).toBeGreaterThan(0);
  });

  it("falls back to the title when an image has no alt text", () => {
    render(
      <OpenViewStaticPlayer
        {...BASE}
        format="image"
        src="/media/hls/img.jpg"
        altText={null}
        transcript={null}
        durationSeconds={8}
        copy={copy("image")}
      />,
    );
    expect(screen.getByRole("img", { name: "Behind the roast" })).toBeInTheDocument();
  });

  it("counts an image's time once it has loaded and offers the sign-up prompt at the end", () => {
    render(
      <OpenViewStaticPlayer
        {...BASE}
        format="image"
        src="/media/hls/img.jpg"
        altText="x"
        transcript={null}
        durationSeconds={4}
        copy={copy("image")}
      />,
    );
    act(() => {
      screen.getByRole("img").dispatchEvent(new Event("load"));
    });
    act(() => {
      vi.advanceTimersByTime(4000);
    });
    expect(reportMock).toHaveBeenCalledWith("session-1", BASE.campaignId, 0, 4);
    expect(screen.getByText(copy("image").finishedHeading)).toBeInTheDocument();
  });

  it("plays audio on a native audio element and always offers the transcript", () => {
    const { container } = render(
      <OpenViewStaticPlayer
        {...BASE}
        format="audio"
        src="/media/hls/clip.m4a"
        altText={null}
        transcript="Welcome to the roastery."
        durationSeconds={30}
        copy={copy("audio")}
      />,
    );
    expect(container.querySelector("audio")).toHaveAttribute("src", "/media/hls/clip.m4a");
    expect(container.querySelector("video")).toBeNull();
    expect(screen.getByText("Transcript")).toBeInTheDocument();
  });
});
