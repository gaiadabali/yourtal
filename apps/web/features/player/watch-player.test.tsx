import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { WatchPlayer, type WatchPlayerProps } from "./watch-player";

vi.mock("./video-player", () => ({ VideoPlayer: () => <p>video player</p> }));
vi.mock("./static-ad-player-lazy", () => ({ StaticAdPlayer: () => <p>static ad player</p> }));

function props(format?: "video" | "image" | "audio"): WatchPlayerProps {
  return {
    campaign: { ...(format === undefined ? {} : { format }) } as WatchPlayerProps["campaign"],
    terms: {} as WatchPlayerProps["terms"],
    locale: "en-AU",
  };
}

describe("WatchPlayer", () => {
  it("plays a video, and a campaign with no format, in the video player", async () => {
    const { rerender } = render(<WatchPlayer {...props("video")} />);
    expect(await screen.findByText("video player")).toBeInTheDocument();
    rerender(<WatchPlayer {...props()} />);
    expect(await screen.findByText("video player")).toBeInTheDocument();
  });

  it("plays an image and an audio ad in the static-ad player", async () => {
    const { rerender } = render(<WatchPlayer {...props("image")} />);
    expect(await screen.findByText("static ad player")).toBeInTheDocument();
    rerender(<WatchPlayer {...props("audio")} />);
    expect(await screen.findByText("static ad player")).toBeInTheDocument();
  });
});
