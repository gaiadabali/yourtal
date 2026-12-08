import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FeedItem } from "@yourtal/contracts/feed";
import { toMinorUnits, toPoints } from "@yourtal/contracts/money";
import feedMessages from "@/messages/en-AU/feed.json";
import { VideoCard } from "./video-card";

vi.mock("./feed-actions", () => ({
  notInterestedAction: vi.fn(),
  setSavedAction: vi.fn(),
}));

function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    campaignId: "11111111-1111-1111-1111-111111111111",
    businessId: "22222222-2222-2222-2222-222222222222",
    merchantName: "Test Merchant",
    title: "Test Campaign",
    synopsis: "A campaign.",
    posterUrl: "https://cdn.example.com/poster.jpg",
    posterVariants: [],
    teaserUrl: "https://cdn.example.com/teaser.mp4",
    durationSeconds: 300,
    rewardPoints: toPoints(100),
    kind: "long_form",
    questionCount: 3,
    maxRewardPoints: toPoints(100),
    estimatedDataMb: 10,
    contentCategory: "food-and-drink",
    tags: [],
    audience: "all_ages",
    region: "AU",
    openViewing: false,
    endingSoon: false,
    why: "Popular right now",
    whyReason: "popular",
    channelHandle: "test-merchant",
    channelLogoUrl: null,
    boosted: false,
    ...overrides,
  };
}

function renderCard(overrides: Partial<FeedItem> = {}) {
  return render(
    <NextIntlClientProvider
      locale="en-AU"
      messages={{ feed: feedMessages, taxonomy: { node: {}, content: {} } }}
    >
      <VideoCard item={item(overrides)} locale="en-AU" saved={false} shareUrl="https://x.test/c" />
    </NextIntlClientProvider>,
  );
}

describe("VideoCard format", () => {
  it("shows a video with no format badge, opening the watch page", () => {
    renderCard();
    expect(screen.queryByText("Image")).not.toBeInTheDocument();
    expect(screen.queryByText("Audio")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Test Campaign" })).toHaveAttribute(
      "href",
      "/watch/11111111-1111-1111-1111-111111111111",
    );
  });

  it("badges an image ad and an audio ad with text and a decorative icon, and shows the poster, never a teaser video", () => {
    const { container, rerender } = renderCard({ format: "image" });
    expect(screen.getByText("Image")).toBeInTheDocument();
    expect(container.querySelector("video")).toBeNull();
    expect(container.querySelector("img")).toHaveAttribute(
      "src",
      "https://cdn.example.com/poster.jpg",
    );
    rerender(
      <NextIntlClientProvider
        locale="en-AU"
        messages={{ feed: feedMessages, taxonomy: { node: {}, content: {} } }}
      >
        <VideoCard
          item={item({ format: "audio" })}
          locale="en-AU"
          saved={false}
          shareUrl="https://x.test/c"
        />
      </NextIntlClientProvider>,
    );
    expect(screen.getByText("Audio")).toBeInTheDocument();
    expect(container.querySelector("svg[aria-hidden='true']")).toBeInTheDocument();
  });

  it("leads with the cash in A$ on the badge when the campaign pays cash, and drops the coin", () => {
    const { container } = renderCard({
      rewardCash: { amountMinor: toMinorUnits(500), currency: "AUD" },
    });
    expect(screen.getByText("up to A$5.00")).toBeInTheDocument();
    expect(screen.queryByText(/up to 100/)).not.toBeInTheDocument();
    expect(container.querySelector("svg[aria-hidden='true']")).toBeNull();
  });

  it("keeps the points badge when the campaign pays no cash", () => {
    renderCard({ rewardCash: null });
    expect(screen.getByText(/up to 100/)).toBeInTheDocument();
  });
});
