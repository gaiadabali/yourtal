"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { ChannelAvatar } from "@yourtal/ui/channel-avatar";
import { CoinMark } from "@yourtal/ui/brand/coin-mark";
import { cn } from "@yourtal/ui/cn";
import { HeadphonesIcon, PictureIcon } from "@/features/player/player-icons";
import { posterFitFor } from "@/features/player/video-box";
import { POSTER_SIZES, posterImgProps } from "./poster-srcset";
import {
  formatFeedCash,
  formatFeedDuration,
  formatFeedPoints,
  type FeedLocale,
} from "./feed-terms";
import type { BrowseItem } from "./home-data";
import { useCategoryLabel } from "./use-category-label";
import { VideoCardMenu } from "./video-card-menu";

export interface VideoCardProps {
  item: BrowseItem;
  locale: FeedLocale;
  saved: boolean;
  shareUrl: string;
  /** A featured card is larger and shows the synopsis. */
  size?: "grid" | "feature";
  /** 13.4.a: above-the-fold cards load their poster first (the page's LCP). */
  priority?: boolean;
}

/** The card says what the brand made: a video, an image or an audio clip. */
const BRAND_LABEL = {
  video: "item.brandVideo",
  image: "item.brandImage",
  audio: "item.brandAudio",
} as const;

/**
 * 13.13.a/e: a long-video card laid out the way YouTube does it: a 16:9
 * poster with the duration, then channel, title and terms underneath. The
 * poster and title open the watch page; Save, Not interested and Share sit in
 * the ⋮ menu. The gold coin pill on the poster is what the video earns.
 */
export function VideoCard({
  item,
  locale,
  saved,
  shareUrl,
  size = "grid",
  priority = false,
}: VideoCardProps) {
  const t = useTranslations("feed");
  const categoryLabel = useCategoryLabel();
  const [hidden, setHidden] = useState(false);
  const href = `/watch/${item.campaignId}`;
  const feature = size === "feature";
  const format = adFormatOf(item);
  const whole = posterFitFor(item) === "contain";

  if (hidden) {
    return (
      <div className="flex aspect-video items-center justify-center rounded-card border border-dashed border-border-subtle p-4 text-center">
        <p className="text-body-sm font-sans text-fg-muted">{t("actions.hidden")}</p>
      </div>
    );
  }

  return (
    <article className="group flex flex-col gap-3">
      <a
        href={href}
        tabIndex={-1}
        aria-hidden="true"
        className="relative block aspect-video overflow-hidden rounded-card bg-surface-sunken"
      >
        {/* Every card keeps the grid's 16:9 slot. A portrait or square poster is shown
            whole on a blurred copy of itself rather than cropped. */}
        {whole ? (
          <img
            src={item.posterUrl}
            alt=""
            aria-hidden="true"
            loading="lazy"
            decoding="async"
            className="absolute inset-0 h-full w-full scale-110 object-cover opacity-70 blur-xl"
          />
        ) : null}
        <img
          src={item.posterUrl}
          {...posterImgProps(
            item.posterVariants,
            feature ? POSTER_SIZES.feature : POSTER_SIZES.grid,
          )}
          alt=""
          loading={priority ? "eager" : "lazy"}
          fetchPriority={priority ? "high" : "low"}
          decoding="async"
          width={640}
          height={360}
          className={cn(
            "relative h-full w-full transition-transform duration-(--duration-slow) ease-standard",
            whole ? "object-contain" : "object-cover group-hover:scale-[1.03]",
          )}
        />
        {/* On-image chrome stays light-on-dark in both themes, like MediaCard's. */}
        <span
          className={cn(
            "absolute left-2 top-2 inline-flex items-center gap-1 rounded-pill bg-overlay py-0.5 pr-2 text-caption font-sans font-bold text-white",
            item.rewardCash ? "pl-2" : "pl-0.5",
          )}
        >
          {item.rewardCash ? (
            t("terms.upToReward", { reward: formatFeedCash(locale, item.rewardCash) })
          ) : (
            <>
              <CoinMark size={16} />
              {t("terms.upTo", { points: formatFeedPoints(locale, item.maxRewardPoints) })}
            </>
          )}
        </span>
        {format === "video" ? null : (
          <span className="absolute bottom-2 left-2 inline-flex items-center gap-1 rounded-control bg-overlay px-1.5 py-0.5 text-caption font-sans font-medium text-white">
            {format === "audio" ? (
              <HeadphonesIcon className="h-3.5 w-3.5" />
            ) : (
              <PictureIcon className="h-3.5 w-3.5" />
            )}
            {t(`format.${format}`)}
          </span>
        )}
        <span className="absolute bottom-2 right-2 rounded-control bg-overlay px-1.5 py-0.5 text-caption font-sans font-medium tabular-nums text-white">
          {formatFeedDuration(t, item.durationSeconds)}
        </span>
      </a>
      <div className="relative flex gap-3 pr-9">
        <a href={`/c/${item.channelHandle}`} tabIndex={-1} aria-hidden="true" className="shrink-0">
          <ChannelAvatar
            decorative
            name={item.merchantName}
            size="md"
            {...(item.channelLogoUrl ? { src: item.channelLogoUrl } : {})}
          />
        </a>
        <div className="flex min-w-0 flex-col gap-1">
          <h3
            className={cn(
              "line-clamp-2 font-display font-bold text-balance text-fg",
              feature ? "text-headline" : "text-body leading-snug",
            )}
          >
            <a
              href={href}
              className="rounded-sm hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {item.title}
            </a>
          </h3>
          {feature && item.synopsis ? (
            <p className="line-clamp-2 text-body-sm font-sans text-fg-muted">{item.synopsis}</p>
          ) : null}
          <a
            href={`/c/${item.channelHandle}`}
            className="line-clamp-1 w-fit text-body-sm font-sans text-fg-muted hover:text-fg"
          >
            {item.merchantName}
          </a>
          <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-caption font-sans text-fg-muted">
            {/* 12.4.d/#9 and 13.23.f (F90): "Sponsored" when boosted, else "Brand video". */}
            <span className="rounded-pill border border-border-control px-1.5 font-medium">
              {item.boosted ? t("item.sponsored") : t(BRAND_LABEL[format])}
            </span>
            <span>{categoryLabel(item.contentCategory)}</span>
            {item.questionCount > 0 ? (
              <>
                <span aria-hidden="true">·</span>
                <span>{t("terms.questions", { count: item.questionCount })}</span>
              </>
            ) : null}
          </p>
        </div>
        <div className="absolute -right-1 -top-1">
          <VideoCardMenu
            campaignId={item.campaignId}
            title={item.title}
            initialSaved={saved}
            shareUrl={shareUrl}
            onHidden={() => setHidden(true)}
          />
        </div>
      </div>
    </article>
  );
}
