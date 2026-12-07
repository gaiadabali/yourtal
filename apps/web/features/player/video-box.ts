import type { CSSProperties } from "react";

/** Landscape, portrait or square: the bucket the campaign stores (`campaign.aspect`). */
export type VideoAspect = "16:9" | "9:16" | "1:1";

export interface VideoShape {
  /** Absent means landscape 16:9 (an older server or a video encoded before shapes were kept). */
  readonly aspect?: VideoAspect | undefined;
  /** The real picture size when the encoder recorded it; `null`/absent for an older video. */
  readonly videoWidth?: number | null | undefined;
  readonly videoHeight?: number | null | undefined;
}

const BUCKET_RATIO: Readonly<Record<VideoAspect, number>> = {
  "16:9": 16 / 9,
  "9:16": 9 / 16,
  "1:1": 1,
};

/** Wider than 21:9 or taller than 1:2.5 is not a shape a phone or a card can use sensibly. */
const MIN_RATIO = 0.4;
const MAX_RATIO = 2.4;

/** width / height of the picture: the real size when known, else the bucket's. */
export function videoRatio(shape: VideoShape): number {
  const { videoWidth: w, videoHeight: h } = shape;
  const real = w && h ? w / h : BUCKET_RATIO[shape.aspect ?? "16:9"];
  return Math.min(MAX_RATIO, Math.max(MIN_RATIO, real));
}

/**
 * The tallest a player may be, as a share of the viewport. A portrait video is
 * limited so the question, controls and the page header stay on screen; a
 * square one a little less; a landscape one is bound by width, not height.
 */
export function maxHeightFor(ratio: number): string {
  if (ratio < 0.95) return "78svh";
  if (ratio <= 1.05) return "70svh";
  return "80svh";
}

/**
 * Inline style for a video box. `aspect-ratio` keeps the box the shape of the
 * picture (no cropping, no bars inside it); `width` is the smaller of the
 * container and the width that the height cap allows at that ratio, so the box
 * narrows instead of overflowing and is centred by its auto margins.
 */
export function videoBoxStyle(shape: VideoShape): CSSProperties {
  const ratio = videoRatio(shape);
  const cap = maxHeightFor(ratio);
  return {
    aspectRatio: `${String(Number(ratio.toFixed(4)))} / 1`,
    width: `min(100%, calc(${cap} * ${String(Number(ratio.toFixed(4)))}))`,
    marginInline: "auto",
  };
}

/** A box with no campaign shape (the audio cover, a retry, the lab): landscape 16:9. */
export const LANDSCAPE_BOX_STYLE: CSSProperties = videoBoxStyle({ aspect: "16:9" });

/** Classes every video box shares; the shape comes from `videoBoxStyle`. */
export const VIDEO_BOX_CLASS = "relative overflow-hidden rounded-lg bg-fg";

/** How a poster fills the 9:16 shorts frame: only a true vertical one fills it, any other is shown whole. */
export function posterFitForShortsFrame(shape: VideoShape): "cover" | "contain" {
  return Math.abs(videoRatio(shape) - 9 / 16) <= 0.08 ? "cover" : "contain";
}

/**
 * How a poster fills a 16:9 slot. A poster within a few percent of 16:9 fills it;
 * any other shape is shown whole on a backdrop instead of having its sides or
 * top and bottom cut off.
 */
export function posterFitFor(shape: VideoShape): "cover" | "contain" {
  return Math.abs(videoRatio(shape) - 16 / 9) <= 0.08 ? "cover" : "contain";
}

/** The "p" of a rendition: its short side (720p portrait is 720x1280); its height when the manifest gives no width. */
export function levelShortSide(level: { width: number; height: number }): number {
  return level.width > 0 && level.height > 0 ? Math.min(level.width, level.height) : level.height;
}
