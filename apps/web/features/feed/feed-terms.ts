import type { FeedItem } from "@yourtal/contracts/feed";
import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { asDisplayPoints, formatPointsIn } from "@yourtal/contracts/money/format";
import {
  formatRewardCash,
  rewardWithCash,
  type CashAmount,
} from "@/features/campaign/campaign-reward-cash";

export type FeedLocale = "en-AU" | "id-ID";

/** The subset of a next-intl translator this module needs, so it stays testable. */
export type FeedTermsTranslator = (key: string, values?: Record<string, string | number>) => string;

export function formatFeedPoints(locale: FeedLocale, points: number): string {
  return formatPointsIn(locale, asDisplayPoints(points));
}

/** "AUD $5.00" or "Rp25.000" for a feed card's cash. */
export function formatFeedCash(locale: FeedLocale, cash: CashAmount): string {
  return formatRewardCash(cash, locale);
}

/** Whole minutes rounded up, so "18 min" never understates how long it takes. */
export function formatFeedDuration(t: FeedTermsTranslator, seconds: number): string {
  return seconds < 60
    ? t("terms.seconds", { count: seconds })
    : t("terms.minutes", { count: Math.ceil(seconds / 60) });
}

export interface FeedTermsInput {
  readonly kind: FeedItem["kind"];
  readonly durationSeconds: number;
  readonly questionCount: number;
  readonly rewardPoints: number;
  readonly maxRewardPoints: number;
  /** The most cash a viewer can earn here; the line then leads with it and the points follow. */
  readonly rewardCash?: CashAmount | null | undefined;
  readonly estimatedDataMb: number;
}

/**
 * The honest terms line shown before any action (11.4.a), e.g.
 * "18 min · 3 questions · up to 112 pts · ~120 MB · finish to earn".
 * Terms with no questions (older Shorts) carry no bonus either. A campaign that pays
 * cash leads with it: "up to AUD $5.00 + 112 pts".
 */
export function feedTermsLine(
  t: FeedTermsTranslator,
  locale: FeedLocale,
  item: FeedTermsInput,
): string {
  const parts = [formatFeedDuration(t, item.durationSeconds)];
  if (item.questionCount === 0) {
    parts.push(
      rewardWithCash(item.rewardCash, formatFeedPoints(locale, item.rewardPoints), locale),
    );
  } else {
    parts.push(t("terms.questions", { count: item.questionCount }));
    const maxPoints = formatFeedPoints(locale, item.maxRewardPoints);
    parts.push(
      item.rewardCash
        ? t("terms.upToReward", { reward: rewardWithCash(item.rewardCash, maxPoints, locale) })
        : t("terms.upTo", { points: maxPoints }),
    );
  }
  parts.push(t("terms.data", { mb: Math.max(1, Math.round(item.estimatedDataMb)) }));
  parts.push(t("terms.finishToEarn"));
  return parts.join(" · ");
}

/**
 * Only a video Short on legacy terms (no questions) earns inside the feed. Every other item,
 * Shorts with an end quiz included, opens the full player, which asks the questions after the content.
 */
export function earnsInFeed(
  item: Pick<FeedItem, "kind" | "durationSeconds" | "questionCount" | "format">,
): boolean {
  return (
    item.kind === "quick" &&
    item.durationSeconds < 60 &&
    item.questionCount === 0 &&
    adFormatOf(item) === "video"
  );
}

/** The Shorts feed is video Shorts only; image and audio ads are long-form and never appear in it. */
export function isShort(item: Pick<FeedItem, "kind" | "format">): boolean {
  return item.kind === "quick" && adFormatOf(item) === "video";
}
