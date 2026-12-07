import { MediaCard } from "@yourtal/ui/media-card";
import { adFormatOf } from "@yourtal/contracts/campaign/ad-format";
import type { FeedItem } from "@yourtal/contracts/feed";
import { videoRatio } from "@/features/player/video-box";
import { POSTER_SIZES, posterCardProps } from "@/features/feed/poster-srcset";
import { feedTermsLine } from "@/features/feed/feed-terms";
import { getFeedTermsTranslator, type FeedLocale } from "./search-feed-terms";

export interface SearchCampaignCardProps {
  item: FeedItem;
  locale: FeedLocale;
}

/** One campaign result (11.7.b) — same honest-terms line convention as the Watch grid and Home feed. */
export function SearchCampaignCard({ item, locale }: SearchCampaignCardProps) {
  const t = getFeedTermsTranslator(locale);
  const format = adFormatOf(item);
  return (
    <MediaCard
      href={`/campaign/${item.campaignId}`}
      poster={item.posterUrl}
      {...posterCardProps(item.posterVariants, POSTER_SIZES.results)}
      posterAlt=""
      aspect={item.aspect ?? "16:9"}
      {...(item.videoWidth && item.videoHeight ? { aspectRatio: videoRatio(item) } : {})}
      title={item.title}
      {...(format === "video" ? {} : { format, formatLabel: t(`format.${format}`) })}
      channel={<span className="text-caption font-sans">{item.merchantName}</span>}
      reward={<span className="text-caption font-sans">{feedTermsLine(t, locale, item)}</span>}
    />
  );
}
