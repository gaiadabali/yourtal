import "@testing-library/jest-dom/vitest";
import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import type { FeedItem } from "@yourtal/contracts/feed";
import { toPoints } from "@yourtal/contracts/money";
import { SearchCampaignCard } from "./search-campaign-card";

function item(overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    campaignId: "11111111-1111-1111-1111-111111111111",
    businessId: "22222222-2222-2222-2222-222222222222",
    merchantName: "Test Merchant",
    title: "Test Campaign",
    synopsis: "A campaign.",
    posterUrl: "https://cdn.example.com/poster.jpg",
    posterVariants: [],
    teaserUrl: "https://cdn.example.com/poster.jpg",
    durationSeconds: 30,
    rewardPoints: toPoints(100),
    kind: "long_form",
    questionCount: 3,
    maxRewardPoints: toPoints(100),
    estimatedDataMb: 1,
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

describe("SearchCampaignCard", () => {
  it("shows no format badge for a video", () => {
    render(<SearchCampaignCard item={item()} locale="en-AU" />);
    expect(screen.queryByText("Image")).not.toBeInTheDocument();
    expect(screen.queryByText("Audio")).not.toBeInTheDocument();
  });

  it("badges an image ad and an audio ad with text, in the viewer's language", () => {
    const { rerender } = render(
      <SearchCampaignCard item={item({ format: "image" })} locale="en-AU" />,
    );
    expect(screen.getByText("Image")).toBeInTheDocument();
    rerender(<SearchCampaignCard item={item({ format: "audio" })} locale="id-ID" />);
    expect(screen.getByText("Audio")).toBeInTheDocument();
    rerender(<SearchCampaignCard item={item({ format: "image" })} locale="id-ID" />);
    expect(screen.getByText("Gambar")).toBeInTheDocument();
  });
});
