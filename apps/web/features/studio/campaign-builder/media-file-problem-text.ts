import { AUDIO_LIMITS, IMAGE_LIMITS } from "@yourtal/contracts/campaign/ad-format";
import type { UploadProblem } from "./media-file-checks";

const MB = 1024 * 1024;

/**
 * The author's-language line for a file problem. Every limit comes from the contract, never from
 * the catalogue, so a changed limit shows up here without a copy edit.
 */
export function uploadProblemText(
  t: (key: string, values?: Record<string, number>) => string,
  problem: UploadProblem,
): string {
  return t(`campaignBuilder.upload.problems.${problem}`, {
    imageMinSide: IMAGE_LIMITS.minShortSidePx,
    imageMaxSide: IMAGE_LIMITS.maxSidePx,
    imageMb: IMAGE_LIMITS.maxBytes / MB,
    audioMb: AUDIO_LIMITS.maxBytes / MB,
    audioMin: AUDIO_LIMITS.minSeconds,
    audioMax: AUDIO_LIMITS.maxSeconds,
  });
}
