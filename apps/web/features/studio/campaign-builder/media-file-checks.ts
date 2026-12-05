import type { AdFileProblem, AdFormat } from "@yourtal/contracts/campaign/ad-format";
import {
  adFormatForContentType,
  checkAudioFacts,
  checkImageFacts,
  checkUploadRequest,
} from "@yourtal/contracts/campaign/ad-format";

/** What the browser can tell us before any bytes upload; the server re-checks everything. */
export type UploadProblem = AdFileProblem | "wrong_format";

export interface FileProbes {
  /** The picture's natural size, or `null` when the browser cannot read it as one. */
  imageSize: (file: File) => Promise<{ width: number; height: number } | null>;
  /** The clip's length in seconds, or `null` when the browser cannot tell (the server then decides). */
  audioSeconds: (file: File) => Promise<number | null>;
}

const AUDIO_PROBE_TIMEOUT_MS = 8_000;

async function readImageSize(file: File): Promise<{ width: number; height: number } | null> {
  try {
    if (typeof createImageBitmap === "function") {
      const bitmap = await createImageBitmap(file);
      const size = { width: bitmap.width, height: bitmap.height };
      bitmap.close();
      return size;
    }
  } catch {
    return null;
  }
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: image.naturalWidth, height: image.naturalHeight });
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(null);
    };
    image.src = url;
  });
}

function readAudioSeconds(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const finish = (seconds: number | null) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      resolve(seconds);
    };
    const timer = setTimeout(() => finish(null), AUDIO_PROBE_TIMEOUT_MS);
    audio.preload = "metadata";
    audio.onloadedmetadata = () =>
      finish(Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : null);
    audio.onerror = () => finish(null);
    audio.src = url;
  });
}

export const browserProbes: FileProbes = {
  imageSize: readImageSize,
  audioSeconds: readAudioSeconds,
};

/**
 * The checks that need no reading of the file: its type belongs to the campaign's format, and
 * its size is within that format's limit. Synchronous, so a video starts uploading at once.
 */
export function quickFileCheck(
  file: { type: string; size: number },
  format: AdFormat,
): UploadProblem | null {
  const problem = checkUploadRequest(file.type, file.size);
  if (problem !== null) return problem;
  return adFormatForContentType(file.type) === format ? null : "wrong_format";
}

/**
 * The checks that read the file: an image's natural size, an audio clip's length. A clip whose
 * length the browser cannot read is let through (the server measures it properly); a picture it
 * cannot decode is not, since nothing could display it either.
 */
export async function deepFileCheck(
  file: File,
  format: AdFormat,
  probes: FileProbes = browserProbes,
): Promise<UploadProblem | null> {
  if (format === "image") {
    const size = await probes.imageSize(file);
    return size === null ? "not_image" : checkImageFacts(size);
  }
  if (format === "audio") {
    const seconds = await probes.audioSeconds(file);
    return seconds === null
      ? null
      : checkAudioFacts({ durationSeconds: seconds, hasAudioStream: true });
  }
  return null;
}
