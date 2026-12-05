import "@testing-library/jest-dom/vitest";
import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import type { FeedItem as FeedItemData } from "@yourtal/contracts/feed";
import { toPoints } from "@yourtal/contracts/money";
import feedMessages from "@/messages/en-AU/feed.json";
import { FeedItem } from "./feed-item";

// `use-quick-earn.ts` and `feed-item-actions.tsx` both call into
// `"./feed-actions"`, a `"use server"` module — mocked the same way
// `register-form.test.tsx` mocks `auth-actions.ts`; this file only tests
// what renders, never a real watch/save/share round trip.
vi.mock("./feed-actions", () => ({
  startWatchAction: vi.fn(),
  reportWatchProgressAction: vi.fn(),
  completeWatchAction: vi.fn(),
  notInterestedAction: vi.fn(),
  setSavedAction: vi.fn(),
}));

function baseItem(overrides: Partial<FeedItemData> = {}): FeedItemData {
  return {
    campaignId: "11111111-1111-1111-1111-111111111111",
    businessId: "22222222-2222-2222-2222-222222222222",
    merchantName: "Test Merchant",
    title: "Test Campaign",
    synopsis: "A campaign for feed-item.test.tsx.",
    posterUrl: "https://cdn.example.com/poster.jpg",
    posterVariants: [],
    teaserUrl: "https://cdn.example.com/teaser.mp4",
    durationSeconds: 30,
    rewardPoints: toPoints(100),
    kind: "long_form",
    questionCount: 0,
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

function renderItem(
  item: FeedItemData,
  props: { mounted?: boolean; priority?: boolean; signedOut?: boolean } = {},
) {
  return render(
    <NextIntlClientProvider locale="en-AU" messages={{ feed: feedMessages }}>
      <FeedItem
        item={item}
        locale="en-AU"
        active={false}
        mounted={props.mounted ?? false}
        {...(props.priority ? { priority: true } : {})}
        postersOnly
        saved={false}
        signedOut={props.signedOut ?? false}
        shareUrl="https://yourtal.com/au/c/campaign-id"
        onHidden={() => undefined}
      />
    </NextIntlClientProvider>,
  );
}

// 12.4.d/#9 and 13.23.f (F90): every card discloses it is a brand's video;
// a boosted one says "Sponsored".
describe("FeedItem — brand disclosure", () => {
  it("labels an unboosted card as a brand video", () => {
    renderItem(baseItem());
    expect(screen.getByText("Brand video")).toBeInTheDocument();
    expect(screen.queryByText("Sponsored")).not.toBeInTheDocument();
  });

  it("labels a boosted card Sponsored", () => {
    renderItem({ ...baseItem(), boosted: true });
    expect(screen.getByText("Sponsored")).toBeInTheDocument();
  });
});

// 14.6.b: the poster is an <img> with srcset, so the browser picks a size for the screen.
describe("FeedItem — responsive poster", () => {
  const variants = [
    { url: "https://cdn.example.com/posters/a-320.jpg", width: 320 },
    { url: "https://cdn.example.com/poster.jpg", width: 640 },
    { url: "https://cdn.example.com/posters/a-960.jpg", width: 960 },
  ];

  it("gives the poster every size, and the first Short's high priority", () => {
    const { container } = renderItem(baseItem({ posterVariants: variants }), { priority: true });
    const img = container.querySelector("img[src='https://cdn.example.com/poster.jpg']");
    expect(img).toHaveAttribute(
      "srcset",
      "https://cdn.example.com/posters/a-320.jpg 320w, https://cdn.example.com/poster.jpg 640w, https://cdn.example.com/posters/a-960.jpg 960w",
    );
    expect(img).toHaveAttribute("sizes", "min(440px, calc(100vw - 2rem))");
    expect(img).toHaveAttribute("fetchpriority", "high");
  });

  it("falls back to the single poster when the server sent no sizes", () => {
    const { container } = renderItem(baseItem());
    const img = container.querySelector("img[src='https://cdn.example.com/poster.jpg']");
    expect(img).not.toHaveAttribute("srcset");
  });
});

// 5.6.c (F8, F79): a visitor watches Open Viewing Shorts and earns nothing, so the card
// offers sign-up where the earn control would be, and no save or hide, which need an account.
describe("FeedItem: signed out", () => {
  const quick = () => baseItem({ kind: "quick", durationSeconds: 30, openViewing: true });

  it("offers Sign up to earn, to the sign-up page returning to Shorts, and no earn control", () => {
    renderItem(quick(), { signedOut: true });
    const signUp = screen.getByRole("link", { name: "Sign up to earn" });
    expect(signUp).toHaveAttribute("href", "/register?returnTo=%2Fshorts");
    expect(screen.queryByRole("button", { name: /^Earn/ })).not.toBeInTheDocument();
    expect(screen.queryByText("Watch & earn")).not.toBeInTheDocument();
  });

  it("keeps Share and Why, and drops Save and Not interested", () => {
    renderItem(quick(), { signedOut: true });
    expect(screen.getByRole("button", { name: "Share" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Save/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Not interested" })).not.toBeInTheDocument();
  });

  it("still shows the earn control to a signed-in viewer", () => {
    renderItem(quick());
    expect(screen.queryByRole("link", { name: "Sign up to earn" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Earn/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^Save/ })).toBeInTheDocument();
  });
});

// 5.13.q: the rail's labels sit on a solid scrim, not on the thin end of the gradient.
describe("FeedItem: action rail scrim", () => {
  it("gives Share and Save their own overlay background", () => {
    renderItem(baseItem());
    for (const name of ["Share", "Save"]) {
      expect(screen.getByRole("button", { name }).className).toContain("bg-overlay");
    }
  });
});

// Shorts now ask their questions after the video, so a Short with questions opens the full player.
describe("FeedItem: a Short with an end quiz", () => {
  it("opens the watch page instead of earning inside the feed", () => {
    renderItem(
      baseItem({ kind: "quick", durationSeconds: 30, questionCount: 3, openViewing: true }),
    );
    expect(screen.getByRole("link", { name: "Watch & earn" })).toHaveAttribute(
      "href",
      "/watch/11111111-1111-1111-1111-111111111111",
    );
    expect(screen.queryByRole("button", { name: /^Earn/ })).not.toBeInTheDocument();
  });
});
