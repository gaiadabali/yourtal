// Zod-free so client components can import it (same convention as campaign-kind.ts).

/**
 * What a campaign's creative is (owner requirement 2026-12-05). A video may be
 * portrait, landscape or square; a Short is a `video` campaign of kind `quick`.
 * Whatever the format, the questions come once the content is finished.
 */
export const AD_FORMATS = ["video", "image", "audio"] as const;
export type AdFormat = (typeof AD_FORMATS)[number];

/**
 * The format dimension of participation events and reports. A Short is a video
 * campaign of kind `quick`; it is reported apart from a long video because the
 * two are bought and read differently.
 */
export const REPORT_FORMATS = ["video", "short", "image", "audio"] as const;
export type ReportFormat = (typeof REPORT_FORMATS)[number];

export function reportFormatOf(
  format: AdFormat,
  kind: "long_form" | "quick",
): ReportFormat {
  return format === "video" && kind === "quick" ? "short" : format;
}

/** A campaign or feed item with no `format` is a video (every row before ad formats). */
export function adFormatOf(item: { readonly format?: AdFormat | undefined }): AdFormat {
  return item.format ?? "video";
}

export const VIDEO_CONTENT_TYPES = ["video/mp4", "video/quicktime", "video/webm"] as const;
export const IMAGE_CONTENT_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
/** `audio/x-m4a` and `audio/x-wav` are what some browsers send for .m4a and .wav. */
export const AUDIO_CONTENT_TYPES = [
  "audio/mpeg",
  "audio/mp4",
  "audio/x-m4a",
  "audio/wav",
  "audio/x-wav",
] as const;

export const AD_UPLOAD_CONTENT_TYPES = [
  ...VIDEO_CONTENT_TYPES,
  ...IMAGE_CONTENT_TYPES,
  ...AUDIO_CONTENT_TYPES,
] as const;
export type AdUploadContentType = (typeof AD_UPLOAD_CONTENT_TYPES)[number];

export function adFormatForContentType(contentType: string): AdFormat | null {
  if ((VIDEO_CONTENT_TYPES as readonly string[]).includes(contentType)) return "video";
  if ((IMAGE_CONTENT_TYPES as readonly string[]).includes(contentType)) return "image";
  if ((AUDIO_CONTENT_TYPES as readonly string[]).includes(contentType)) return "audio";
  return null;
}

/** The file extension an upload is stored under; the object key never trusts the client's filename. */
export function extensionForContentType(contentType: string): string {
  switch (contentType) {
    case "video/mp4":
      return "mp4";
    case "video/quicktime":
      return "mov";
    case "image/jpeg":
      return "jpg";
    case "image/png":
      return "png";
    case "image/webp":
      return "webp";
    case "audio/mpeg":
      return "mp3";
    case "audio/mp4":
    case "audio/x-m4a":
      return "m4a";
    case "audio/wav":
    case "audio/x-wav":
      return "wav";
    default:
      return "webm";
  }
}

const MB = 1024 * 1024;

export const IMAGE_LIMITS = {
  maxBytes: 10 * MB,
  /** The short side must be at least this, so a card and a full-width view stay sharp. */
  minShortSidePx: 600,
  maxSidePx: 6_000,
  maxPixels: 24_000_000,
  /** The minimum time an image must stay in view before the quiz (the campaign's `durationSeconds`). */
  minViewSeconds: 5,
  maxViewSeconds: 60,
  defaultViewSeconds: 8,
  altTextMin: 5,
  altTextMax: 250,
} as const;

export const AUDIO_LIMITS = {
  maxBytes: 100 * MB,
  minSeconds: 10,
  maxSeconds: 300,
  transcriptMin: 20,
  transcriptMax: 20_000,
} as const;

export type AdFileProblem =
  | "unsupported_type"
  | "too_large"
  | "image_too_small"
  | "image_too_large"
  | "audio_too_short"
  | "audio_too_long"
  | "not_audio"
  | "not_image";

/** Checks what is known before upload: type and size. */
export function checkUploadRequest(contentType: string, sizeBytes: number): AdFileProblem | null {
  const format = adFormatForContentType(contentType);
  if (format === null) return "unsupported_type";
  const max =
    format === "image" ? IMAGE_LIMITS.maxBytes : format === "audio" ? AUDIO_LIMITS.maxBytes : null;
  return max !== null && sizeBytes > max ? "too_large" : null;
}

/** Checks the picture the worker (or the browser) measured. */
export function checkImageFacts(facts: { width: number; height: number }): AdFileProblem | null {
  const { width, height } = facts;
  if (!(width > 0 && height > 0)) return "not_image";
  if (Math.min(width, height) < IMAGE_LIMITS.minShortSidePx) return "image_too_small";
  if (
    Math.max(width, height) > IMAGE_LIMITS.maxSidePx ||
    width * height > IMAGE_LIMITS.maxPixels
  ) {
    return "image_too_large";
  }
  return null;
}

/** Checks the clip the worker measured: it must carry audio and be within the length limits. */
export function checkAudioFacts(facts: {
  durationSeconds: number;
  hasAudioStream: boolean;
}): AdFileProblem | null {
  if (!facts.hasAudioStream) return "not_audio";
  if (facts.durationSeconds < AUDIO_LIMITS.minSeconds) return "audio_too_short";
  if (facts.durationSeconds > AUDIO_LIMITS.maxSeconds) return "audio_too_long";
  return null;
}

/** Plain English for the worker's failure text; Studio words the same codes in the author's language. */
export function describeAdFileProblem(problem: AdFileProblem): string {
  switch (problem) {
    case "unsupported_type":
      return "That file type is not supported.";
    case "too_large":
      return "That file is larger than the limit for its type.";
    case "image_too_small":
      return `The image's shorter side must be at least ${String(IMAGE_LIMITS.minShortSidePx)} pixels.`;
    case "image_too_large":
      return `The image is too large (at most ${String(IMAGE_LIMITS.maxSidePx)} pixels on a side).`;
    case "audio_too_short":
      return `The audio must be at least ${String(AUDIO_LIMITS.minSeconds)} seconds long.`;
    case "audio_too_long":
      return `The audio must be at most ${String(AUDIO_LIMITS.maxSeconds)} seconds long.`;
    case "not_audio":
      return "That file has no audio track.";
    case "not_image":
      return "That file could not be read as a picture.";
  }
}

/** Alt text (image) and transcript (audio) a campaign needs before review. */
export function accessibilityTextProblem(
  format: AdFormat,
  text: string | null | undefined,
): "missing" | "too_short" | "too_long" | null {
  if (format === "video") return null;
  const value = (text ?? "").trim();
  if (value.length === 0) return "missing";
  const [min, max] =
    format === "image"
      ? [IMAGE_LIMITS.altTextMin, IMAGE_LIMITS.altTextMax]
      : [AUDIO_LIMITS.transcriptMin, AUDIO_LIMITS.transcriptMax];
  if (value.length < min) return "too_short";
  return value.length > max ? "too_long" : null;
}
