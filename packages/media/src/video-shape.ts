/**
 * Which shape a video is: the one place that decides it, so the probe, the
 * ladder, the teaser and the posters never disagree. Pure (no node imports).
 *
 * Three stored buckets (`campaign.campaigns.aspect`): `16:9` is any landscape
 * video (16:9, 4:3, 21:9 ...), `9:16` any portrait one (9:16, 4:5, 3:4 ...),
 * `1:1` a square. The real pixel size is stored beside it (`video_width`,
 * `video_height`), so the player draws the exact ratio and a 4:5 clip needs no
 * bucket of its own.
 */
export type VideoAspect = "16:9" | "9:16" | "1:1";

/** width/height within this band counts as square: 1080x1080 and a 1080x1000 phone crop alike. */
export const SQUARE_RATIO_MIN = 0.9;
export const SQUARE_RATIO_MAX = 1.1;

export function classifyAspect(width: number, height: number): VideoAspect {
  const ratio = width / height;
  if (ratio >= SQUARE_RATIO_MIN && ratio <= SQUARE_RATIO_MAX) return "1:1";
  return ratio > 1 ? "16:9" : "9:16";
}

export interface DisplaySizeInput {
  readonly width: number;
  readonly height: number;
  /** Degrees from the display matrix or the `rotate` tag; phones film portrait as a rotated landscape. */
  readonly rotation?: number;
  /** `num:den` from ffprobe, e.g. "4:3" for anamorphic pixels; "0:1" and "1:1" mean square pixels. */
  readonly sampleAspectRatio?: string;
}

/** The size a viewer sees: rotation applied, non-square pixels stretched, both sides even. */
export function displaySize(input: DisplaySizeInput): { width: number; height: number } {
  let width = input.width;
  let height = input.height;
  const sar = parseSampleAspectRatio(input.sampleAspectRatio);
  if (sar > 0 && Math.abs(sar - 1) > 0.01) width = Math.round(width * sar);
  const turns = Math.round(Math.abs(input.rotation ?? 0) / 90) % 2;
  if (turns === 1) [width, height] = [height, width];
  return { width: even(width), height: even(height) };
}

function parseSampleAspectRatio(value: string | undefined): number {
  if (value === undefined) return 1;
  const [num, den] = value.split(":").map(Number);
  if (num === undefined || den === undefined || !(num > 0) || !(den > 0)) return 1;
  return num / den;
}

function even(value: number): number {
  return Math.max(2, value - (value % 2));
}

/**
 * Whether the teaser can fill its 9:16 canvas by cropping. Only a true
 * vertical clip does (9:16 within a few percent); 4:5, square and landscape
 * stay whole and sit on a blurred copy of themselves instead of losing sides.
 */
export function teaserFillsCanvas(width: number, height: number): boolean {
  const ratio = width / height;
  return ratio >= 0.5 && ratio <= 0.62;
}
