import { execFile } from "node:child_process";
import { promisify } from "node:util";
import path from "node:path";

const execFileAsync = promisify(execFile);

/** What ffprobe says about an uploaded image or audio file. Plain data, so the checks on it are testable without ffmpeg. */
export interface StaticProbe {
  readonly durationSeconds: number;
  readonly streams: readonly {
    readonly codecType: string;
    readonly codecName: string;
    readonly width: number | null;
    readonly height: number | null;
    /** Cover art inside an audio file: a picture, not a video. */
    readonly attachedPic: boolean;
  }[];
}

export async function probeStatic(filePath: string): Promise<StaticProbe> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_type,codec_name,width,height:stream_disposition=attached_pic:format=duration",
    "-of",
    "json",
    filePath,
  ]);
  return parseStaticProbe(stdout);
}

interface RawProbe {
  streams?: readonly {
    codec_type?: string;
    codec_name?: string;
    width?: number;
    height?: number;
    disposition?: { attached_pic?: number };
  }[];
  format?: { duration?: string };
}

export function parseStaticProbe(json: string): StaticProbe {
  const raw = JSON.parse(json) as RawProbe;
  const duration = Number.parseFloat(raw.format?.duration ?? "0");
  return {
    durationSeconds: Number.isFinite(duration) ? Math.round(duration) : 0,
    streams: (raw.streams ?? []).map((stream) => ({
      codecType: stream.codec_type ?? "",
      codecName: stream.codec_name ?? "",
      width: stream.width ?? null,
      height: stream.height ?? null,
      attachedPic: stream.disposition?.attached_pic === 1,
    })),
  };
}

/** The picture codecs an image upload may really be; a GIF, an SVG or a video renamed .png is refused. */
const IMAGE_CODECS: ReadonlySet<string> = new Set(["mjpeg", "png", "webp"]);

export type StaticFileVerdict =
  | { readonly ok: true; readonly width: number; readonly height: number }
  | { readonly ok: false; readonly problem: "not_image" };

/** The first stream must be one still picture in an accepted codec (the declared type is not trusted). */
export function judgeImageProbe(probe: StaticProbe): StaticFileVerdict {
  const pictures = probe.streams.filter((stream) => stream.codecType === "video");
  const picture = pictures[0];
  if (
    pictures.length !== 1 ||
    picture === undefined ||
    !IMAGE_CODECS.has(picture.codecName) ||
    picture.width === null ||
    picture.height === null ||
    probe.streams.some((stream) => stream.codecType === "audio")
  ) {
    return { ok: false, problem: "not_image" };
  }
  return { ok: true, width: picture.width, height: picture.height };
}

/** Facts for `checkAudioFacts`: a real audio stream, and no moving picture hiding in the file. */
export function judgeAudioProbe(probe: StaticProbe): {
  readonly hasAudioStream: boolean;
  readonly durationSeconds: number;
} {
  const hasVideo = probe.streams.some(
    (stream) => stream.codecType === "video" && !stream.attachedPic,
  );
  return {
    hasAudioStream: !hasVideo && probe.streams.some((stream) => stream.codecType === "audio"),
    durationSeconds: probe.durationSeconds,
  };
}

/** The display copy: at most 2048 px on the long side, metadata (EXIF, GPS) stripped, WebP (keeps transparency). */
export const IMAGE_DISPLAY_LONG_SIDE = 2048;

export function imageDisplayArgs(inputPath: string, outputPath: string): string[] {
  const side = String(IMAGE_DISPLAY_LONG_SIDE);
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-vf",
    `scale='if(gt(iw,ih),min(${side},iw),-2)':'if(gt(iw,ih),-2,min(${side},ih))'`,
    "-frames:v",
    "1",
    "-map_metadata",
    "-1",
    "-c:v",
    "libwebp",
    "-quality",
    "85",
    outputPath,
  ];
}

export async function renderImageDisplay(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync("ffmpeg", imageDisplayArgs(inputPath, outputPath));
}

export const AUDIO_BITRATE_KBPS = 128;

/** AAC in an .m4a: plays in every browser, whatever the upload was (WAV is far larger). No picture, no tags. */
export function audioNormaliseArgs(inputPath: string, outputPath: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-vn",
    "-map_metadata",
    "-1",
    "-c:a",
    "aac",
    "-b:a",
    `${String(AUDIO_BITRATE_KBPS)}k`,
    "-movflags",
    "+faststart",
    outputPath,
  ];
}

export async function renderAudio(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync("ffmpeg", audioNormaliseArgs(inputPath, outputPath));
}

/** A 16:9 card with the clip's waveform on a dark ground: the audio ad's poster, with no extra upload. */
export function audioPosterArgs(inputPath: string, outputPath: string): string[] {
  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-filter_complex",
    "[0:a]aformat=channel_layouts=mono,showwavespic=s=1280x720:colors=0xF5B800[w];" +
      "color=c=0x14141F:s=1280x720[bg];[bg][w]overlay=format=auto,format=rgb24[out]",
    "-map",
    "[out]",
    "-frames:v",
    "1",
    outputPath,
  ];
}

export async function renderAudioPoster(inputPath: string, outputPath: string): Promise<void> {
  await execFileAsync("ffmpeg", audioPosterArgs(inputPath, outputPath));
}

/** Estimated bytes a viewer downloads: the file itself (image) or the normalised audio. */
export function staticOutputPath(workDir: string, format: "image" | "audio"): string {
  return path.join(workDir, format === "image" ? "display.webp" : "audio.m4a");
}
