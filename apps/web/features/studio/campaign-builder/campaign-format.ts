import type { CampaignKind } from "@yourtal/contracts/campaign";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import {
  AUDIO_CONTENT_TYPES,
  AUDIO_LIMITS,
  IMAGE_CONTENT_TYPES,
  IMAGE_LIMITS,
} from "@yourtal/contracts/campaign/ad-format";

/** What the author picks when starting a campaign; the upload must match it afterwards. */
export interface NewCampaignChoice {
  format: AdFormat;
  kind: CampaignKind;
  /** An image's minimum view time, an audio clip's intended length; a video's placeholder until it is processed. */
  durationSeconds: number;
}

/** The API refuses a Short longer than this ("A Short must be 60 seconds or less"). */
export const SHORT_MAX_SECONDS = 60;
const VIDEO_PLACEHOLDER_SECONDS = 60;
const AUDIO_DEFAULT_SECONDS = 60;

/** A fresh choice for a format: an image or audio ad is never a Short. */
export function choiceForFormat(format: AdFormat): NewCampaignChoice {
  switch (format) {
    case "image":
      return {
        format,
        kind: "long_form",
        durationSeconds: IMAGE_LIMITS.defaultViewSeconds,
      };
    case "audio":
      return { format, kind: "long_form", durationSeconds: AUDIO_DEFAULT_SECONDS };
    case "video":
      return { format, kind: "long_form", durationSeconds: VIDEO_PLACEHOLDER_SECONDS };
  }
}

/** The range a format's length field accepts; a video has no length field (it is measured after upload). */
export function lengthBounds(format: AdFormat): { min: number; max: number } | null {
  if (format === "image") {
    return { min: IMAGE_LIMITS.minViewSeconds, max: IMAGE_LIMITS.maxViewSeconds };
  }
  if (format === "audio") return { min: AUDIO_LIMITS.minSeconds, max: AUDIO_LIMITS.maxSeconds };
  return null;
}

/** True when the choice is one the API will take. */
export function choiceIsValid(choice: NewCampaignChoice): boolean {
  if (choice.format !== "video" && choice.kind !== "long_form") return false;
  if (choice.kind === "quick" && choice.durationSeconds > SHORT_MAX_SECONDS) return false;
  const bounds = lengthBounds(choice.format);
  if (bounds === null) return true;
  return (
    Number.isInteger(choice.durationSeconds) &&
    choice.durationSeconds >= bounds.min &&
    choice.durationSeconds <= bounds.max
  );
}

/** The file picker's `accept` for a format. */
export function acceptFor(format: AdFormat): string {
  if (format === "image") return IMAGE_CONTENT_TYPES.join(",");
  if (format === "audio") return AUDIO_CONTENT_TYPES.join(",");
  return "video/*";
}
