import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";

/**
 * The catalogue key for what the page is about: `campaign.ctaBody` stays as it is for a video, and
 * becomes `campaign.byFormat.image.ctaBody` for an image. Only keys with a `byFormat` twin in
 * `public.json` may go through here.
 */
export function formatKey(key: string, format: AdFormat): string {
  if (format === "video") return key;
  const dot = key.indexOf(".");
  return `${key.slice(0, dot)}.byFormat.${format}.${key.slice(dot + 1)}`;
}
