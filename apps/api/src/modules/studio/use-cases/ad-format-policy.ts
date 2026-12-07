import type { CampaignKind } from "@yourtal/contracts/campaign";
import { AUDIO_LIMITS, IMAGE_LIMITS, type AdFormat } from "@yourtal/contracts/campaign/ad-format";
import type { InvalidAdFormatError } from "../studio.errors";

/**
 * docs/16 Y: the rules a campaign's format adds. An image's `durationSeconds` is
 * the minimum time it stays in view, an audio ad's is its length (the real one
 * replaces it when the file is processed) and neither is a Short. Both can be
 * Open Viewing: the file is signed per session like a video (docs/16 AA7).
 */
export function adFormatRefusal(input: {
  readonly format: AdFormat;
  readonly kind: CampaignKind;
  readonly durationSeconds: number;
  readonly openViewing: boolean;
}): InvalidAdFormatError | null {
  if (input.format === "video") return null;
  if (input.kind !== "long_form") return { type: "invalid_ad_format", reason: "not_long_form" };
  if (input.format === "image") {
    const ok =
      input.durationSeconds >= IMAGE_LIMITS.minViewSeconds &&
      input.durationSeconds <= IMAGE_LIMITS.maxViewSeconds;
    return ok ? null : { type: "invalid_ad_format", reason: "view_time" };
  }
  const ok =
    input.durationSeconds >= AUDIO_LIMITS.minSeconds &&
    input.durationSeconds <= AUDIO_LIMITS.maxSeconds;
  return ok ? null : { type: "invalid_ad_format", reason: "audio_length" };
}
