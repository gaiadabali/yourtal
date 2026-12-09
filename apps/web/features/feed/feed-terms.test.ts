import { createTranslator } from "next-intl";
import { describe, expect, it } from "vitest";
import enAU from "@/messages/en-AU/feed.json";
import idID from "@/messages/id-ID/feed.json";
import { earnsInFeed, feedTermsLine, formatFeedPoints, isShort } from "./feed-terms";
import type { FeedTermsTranslator } from "./feed-terms";

function translator(locale: "en-AU" | "id-ID"): FeedTermsTranslator {
  const t = createTranslator({
    locale,
    messages: { feed: locale === "en-AU" ? enAU : idID },
    namespace: "feed",
  });
  return (key, values) => t(key as never, values as never);
}

const LONG = {
  kind: "long_form",
  durationSeconds: 18 * 60 - 20,
  questionCount: 3,
  rewardPoints: 90,
  maxRewardPoints: 112,
  estimatedDataMb: 119.6,
} as const;

describe("feedTermsLine", () => {
  it("states length, questions, the most you can earn, data and the finish rule (AU)", () => {
    expect(feedTermsLine(translator("en-AU"), "en-AU", LONG)).toBe(
      `18 min · 3 questions · up to ${formatFeedPoints("en-AU", 112)} · ~120 MB · finish to earn`,
    );
  });

  it("leads with the cash and puts the points second when the campaign pays cash", () => {
    const rewardCash = { amountMinor: 500, currency: "AUD" } as const;
    expect(feedTermsLine(translator("en-AU"), "en-AU", { ...LONG, rewardCash })).toBe(
      `18 min · 3 questions · up to AUD $5.00 + ${formatFeedPoints("en-AU", 112)} · ~120 MB · finish to earn`,
    );
    const quick = feedTermsLine(translator("en-AU"), "en-AU", {
      ...LONG,
      questionCount: 0,
      rewardCash,
    });
    expect(quick).toContain(`AUD $5.00 + ${formatFeedPoints("en-AU", 90)}`);
  });

  it("writes rupiah for an Indonesian campaign", () => {
    const line = feedTermsLine(translator("id-ID"), "id-ID", {
      ...LONG,
      rewardCash: { amountMinor: 25000, currency: "IDR" },
    });
    expect(line).toMatch(/hingga Rp\s?25\.000 \+ /);
  });

  it("never rounds a length down", () => {
    const line = feedTermsLine(translator("en-AU"), "en-AU", { ...LONG, durationSeconds: 61 });
    expect(line.startsWith("2 min")).toBe(true);
  });

  it("gives a quick campaign its seconds and flat reward, with no questions", () => {
    const line = feedTermsLine(translator("en-AU"), "en-AU", {
      ...LONG,
      kind: "quick",
      durationSeconds: 45,
      questionCount: 0,
      rewardPoints: 4,
      maxRewardPoints: 4,
      estimatedDataMb: 7.5,
    });
    expect(line.startsWith("45 s · 4")).toBe(true);
    expect(line).not.toContain("question");
    expect(line).not.toContain("up to");
  });

  it("lists a Short's end-quiz questions and the most it can earn", () => {
    const line = feedTermsLine(translator("en-AU"), "en-AU", {
      ...LONG,
      kind: "quick",
      durationSeconds: 45,
      questionCount: 2,
    });
    expect(line).toContain("2 questions");
    expect(line).toContain("up to");
  });

  it("speaks Indonesian for an id-ID viewer", () => {
    const line = feedTermsLine(translator("id-ID"), "id-ID", LONG);
    expect(line).toContain("3 pertanyaan");
    expect(line).toContain("hingga");
  });
});

describe("earnsInFeed", () => {
  const legacy = { kind: "quick", durationSeconds: 59, questionCount: 0 } as const;

  it("is true only for a video Short on legacy terms with no questions", () => {
    expect(earnsInFeed(legacy)).toBe(true);
    expect(earnsInFeed({ ...legacy, format: "video" })).toBe(true);
    expect(earnsInFeed({ ...legacy, durationSeconds: 60 })).toBe(false);
    expect(earnsInFeed({ ...legacy, kind: "long_form", durationSeconds: 30 })).toBe(false);
  });

  it("opens the full player for a Short that asks end-quiz questions", () => {
    expect(earnsInFeed({ ...legacy, questionCount: 3 })).toBe(false);
  });

  it("never earns in the feed for an image or audio ad", () => {
    expect(earnsInFeed({ ...legacy, format: "image" })).toBe(false);
    expect(earnsInFeed({ ...legacy, format: "audio" })).toBe(false);
  });
});

describe("isShort", () => {
  it("accepts a quick video, with or without a format", () => {
    expect(isShort({ kind: "quick" })).toBe(true);
    expect(isShort({ kind: "quick", format: "video" })).toBe(true);
  });

  it("rejects long-form items and any image or audio item", () => {
    expect(isShort({ kind: "long_form" })).toBe(false);
    expect(isShort({ kind: "quick", format: "image" })).toBe(false);
    expect(isShort({ kind: "quick", format: "audio" })).toBe(false);
  });
});
