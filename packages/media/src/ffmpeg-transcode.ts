import { execFile } from "node:child_process";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { promisify } from "node:util";
import path from "node:path";

import { POSTER_JPEG_QUALITY, POSTER_LONG_SIDES, type PosterLongSide } from "./poster-variants";
import { classifyAspect, displaySize, teaserFillsCanvas, type VideoAspect } from "./video-shape";

const execFileAsync = promisify(execFile);

export interface ProbeResult {
  readonly durationSeconds: number;
  /** "16:9" landscape, "9:16" portrait, "1:1" square: campaign.campaigns' own CHECK values. */
  readonly aspect: VideoAspect;
  /** What a viewer sees: rotation and pixel shape applied (video-shape.ts). */
  readonly width: number;
  readonly height: number;
}

/** ffprobe the source once, for the facts every other step needs (7.2.b). */
export async function probeInput(filePath: string): Promise<ProbeResult> {
  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v:0",
    "-show_entries",
    "stream=width,height,sample_aspect_ratio:stream_tags=rotate:stream_side_data=rotation",
    "-show_entries",
    "format=duration",
    "-of",
    "json",
    filePath,
  ]);
  const parsed = JSON.parse(stdout) as {
    streams?: readonly {
      width?: number;
      height?: number;
      sample_aspect_ratio?: string;
      tags?: { rotate?: string };
      side_data_list?: readonly { rotation?: number }[];
    }[];
    format?: { duration?: string };
  };
  const stream = parsed.streams?.[0];
  const width = stream?.width;
  const height = stream?.height;
  const duration = parsed.format?.duration;
  if (width === undefined || height === undefined || duration === undefined) {
    throw new Error(`ffprobe could not read a video stream/duration from ${filePath}`);
  }
  const rotation =
    stream?.side_data_list?.find((entry) => entry.rotation !== undefined)?.rotation ??
    Number.parseFloat(stream?.tags?.rotate ?? "0");
  const shown = displaySize({
    width,
    height,
    rotation: Number.isFinite(rotation) ? rotation : 0,
    ...(stream?.sample_aspect_ratio !== undefined
      ? { sampleAspectRatio: stream.sample_aspect_ratio }
      : {}),
  });
  return {
    durationSeconds: Math.round(Number.parseFloat(duration)),
    aspect: classifyAspect(shown.width, shown.height),
    width: shown.width,
    height: shown.height,
  };
}

/**
 * One rendition of the HLS ladder (7.2.b: 360p/540p/720p, 6 s segments).
 * `height` is the SHORT side of the picture (the "p" in 720p), whatever the
 * orientation: 720p landscape is 1280x720, 720p portrait is 720x1280 and 720p
 * square is 720x720.
 */
export interface HlsRendition {
  readonly dir: string;
  readonly height: number;
  readonly videoBitrateKbps: number;
}

export const HLS_LADDER: readonly HlsRendition[] = [
  { dir: "v0", height: 360, videoBitrateKbps: 800 },
  { dir: "v1", height: 540, videoBitrateKbps: 1400 },
  { dir: "v2", height: 720, videoBitrateKbps: 2500 },
];

const SEGMENT_SECONDS = 6;

/**
 * What Studio shows when a transcode fails. ffmpeg's own message carries the
 * whole command line (paths, maps), so it is logged server-side and never
 * sent to the user (10.7.a).
 */
export const TRANSCODE_FAILURE_MESSAGE =
  "We couldn't process this video. Please check the file plays on your device and try uploading it again.";

/**
 * Renders the whole ABR ladder plus its master playlist into `outputDir` in
 * one ffmpeg pass — the same `split`+`scale`+`-var_stream_map` shape
 * `packages/media/scripts/generate-fixture.mjs` already uses for the
 * fixture, so the two never describe two different ways to build one.
 * Returns each rendition's produced byte size, for `estimatedBytes`
 * (540p/v1) and Studio's own display.
 */
export interface HlsRenditionBytes {
  readonly v360: number;
  readonly v540: number;
  readonly v720: number;
}

/** True when the source carries at least one audio stream (10.7.a). */
export async function probeHasAudio(filePath: string): Promise<boolean> {
  const { stdout } = await execFileAsync("ffprobe", [
    ...["-v", "error", "-select_streams", "a", "-show_entries", "stream=index"],
    ...["-of", "csv=p=0", filePath],
  ]);
  return stdout.trim() !== "";
}

/**
 * The ffmpeg argument list for the ladder. A source with no audio track gets
 * video-only variants: `-map a:0?` plus an `a:N` entry in `-var_stream_map`
 * made ffmpeg refuse the whole job (10.7.a, found 2026-11-27).
 */
/** Scales the short side to `shortSide`, keeping the shape; the long side follows, even. */
export function ladderScaleFilter(shortSide: number): string {
  const side = String(shortSide);
  return `scale='if(gt(iw,ih),-2,${side})':'if(gt(iw,ih),${side},-2)'`;
}

export function buildHlsArgs(inputPath: string, outputDir: string, hasAudio: boolean): string[] {
  const scaleGraph = [
    `[0:v]split=${String(HLS_LADDER.length)}${HLS_LADDER.map((_, i) => `[s${String(i)}]`).join("")}`,
    ...HLS_LADDER.map(
      (rung, i) => `[s${String(i)}]${ladderScaleFilter(rung.height)}[v${String(i)}out]`,
    ),
  ].join(";");

  const rungArgs = HLS_LADDER.flatMap((rung, i) => [
    "-map",
    `[v${String(i)}out]`,
    `-b:v:${String(i)}`,
    `${String(rung.videoBitrateKbps)}k`,
    `-maxrate:v:${String(i)}`,
    `${String(Math.round(rung.videoBitrateKbps * 1.1))}k`,
    `-bufsize:v:${String(i)}`,
    `${String(rung.videoBitrateKbps * 2)}k`,
  ]);

  return [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-i",
    inputPath,
    "-filter_complex",
    scaleGraph,
    ...rungArgs,
    ...(hasAudio ? HLS_LADDER.flatMap(() => ["-map", "a:0"]) : []),
    "-c:v",
    "libx264",
    ...(hasAudio ? ["-c:a", "aac", "-b:a", "96k"] : []),
    "-preset",
    "veryfast",
    "-profile:v",
    "baseline",
    "-level",
    "3.1",
    "-pix_fmt",
    "yuv420p",
    // F66-adjacent (found 2026-09-28, 7.2.f): `-g`/`-keyint_min` as a FRAME
    // count assumed 30 fps (`SEGMENT_SECONDS * 30`), so a source at any
    // other frame rate got the wrong keyframe interval and therefore the
    // wrong segment length -- a real 24 fps clip produced 7.5 s segments,
    // not 6 s (180 frames / 24 fps), and every test clip here happened to
    // be a synthetic 30 fps `testsrc`, which hid it. `-force_key_frames`
    // with a time expression forces a keyframe every SEGMENT_SECONDS of
    // PLAYBACK TIME regardless of the input's frame rate, so `-hls_time`
    // always finds one to cut on.
    "-force_key_frames",
    `expr:gte(t,n_forced*${String(SEGMENT_SECONDS)})`,
    "-sc_threshold",
    "0",
    "-f",
    "hls",
    "-hls_time",
    String(SEGMENT_SECONDS),
    "-hls_playlist_type",
    "vod",
    "-hls_segment_type",
    "mpegts",
    "-var_stream_map",
    HLS_LADDER.map((_, i) => (hasAudio ? `v:${String(i)},a:${String(i)}` : `v:${String(i)}`)).join(
      " ",
    ),
    "-master_pl_name",
    "index.m3u8",
    // Forward slashes always: ffmpeg copies the separator it is given into
    // the URIs it writes into the master playlist (generate-fixture.mjs's
    // own note on this). `path.join` on Windows would corrupt every entry.
    "-hls_segment_filename",
    `${outputDir.split(path.sep).join("/")}/v%v/segment%d.ts`,
    `${outputDir.split(path.sep).join("/")}/v%v/index.m3u8`,
  ];
}

export async function renderHlsLadder(
  inputPath: string,
  outputDir: string,
): Promise<HlsRenditionBytes> {
  await execFileAsync("ffmpeg", buildHlsArgs(inputPath, outputDir, await probeHasAudio(inputPath)));

  function bytesOf(dir: string): number {
    const full = path.join(outputDir, dir);
    return readdirSync(full).reduce((sum, file) => sum + statSync(path.join(full, file)).size, 0);
  }
  return { v360: bytesOf("v0"), v540: bytesOf("v1"), v720: bytesOf("v2") };
}

export interface RenderedPoster {
  readonly longSide: PosterLongSide;
  readonly path: string;
}

/** Scales to `longSide` on the long edge, keeping the aspect ratio (14.6.b). */
export function posterScaleFilter(longSide: number): string {
  const side = String(longSide);
  return `scale='if(gt(iw,ih),${side},-2)':'if(gt(iw,ih),-2,${side})'`;
}

/**
 * Every poster size from one frame, taken partway through the clip so it is
 * rarely a black opening frame. 13.4.f: 640 px is the card-size poster (~20-40
 * KB) that is the LCP image on Home, Store and Shorts; 14.6.b adds 320 and 960
 * for `srcset`. Files land in `outputDir` as `poster-<longSide>.jpg`.
 */
export async function renderPosterLadder(
  inputPath: string,
  outputDir: string,
  atSeconds: number,
): Promise<RenderedPoster[]> {
  const rendered = POSTER_LONG_SIDES.map((longSide) => ({
    longSide,
    path: path.join(outputDir, `poster-${String(longSide)}.jpg`),
  }));
  const graph = [
    `[0:v]split=${String(rendered.length)}${rendered.map((_, i) => `[s${String(i)}]`).join("")}`,
    ...rendered.map(
      (poster, i) => `[s${String(i)}]${posterScaleFilter(poster.longSide)}[p${String(i)}]`,
    ),
  ].join(";");
  await execFileAsync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(atSeconds),
    "-i",
    inputPath,
    "-filter_complex",
    graph,
    ...rendered.flatMap((poster, i) => [
      "-map",
      `[p${String(i)}]`,
      "-frames:v",
      "1",
      "-q:v",
      String(POSTER_JPEG_QUALITY[poster.longSide]),
      poster.path,
    ]),
  ]);
  return rendered;
}

export interface TeaserInput {
  readonly inputPath: string;
  readonly outputPath: string;
  readonly startSeconds: number;
  readonly aspect: VideoAspect;
  /** Display size from the probe; without it the bucket alone decides how the teaser is framed. */
  readonly width?: number;
  readonly height?: number;
}

const TEASER_DURATION_SECONDS = 15;
const TEASER_WIDTH = 540;
const TEASER_HEIGHT = 960;
/**
 * Budgeted under 7.2.b's 800 kbps/1.5 MB ceiling with margin: 15 s at
 * (620 + 64) kbps is ~1.28 MB, and `-fs` below is the hard backstop.
 */
const TEASER_VIDEO_KBPS = 620;
const TEASER_AUDIO_KBPS = 64;
const TEASER_MAX_BYTES = 1.5 * 1024 * 1024;

/**
 * The teaser (7.2.b). A true 9:16 source is scaled/cropped straight to
 * 540x960. Anything else (landscape, square, 4:5) is not cropped: scaled to
 * fit and centred on a blurred, zoomed copy of the same frame filling the
 * rest of the canvas.
 */
export async function renderTeaser(input: TeaserInput): Promise<void> {
  const fills =
    input.width !== undefined && input.height !== undefined
      ? teaserFillsCanvas(input.width, input.height)
      : input.aspect === "9:16";
  const filter =
    fills
      ? `scale=${String(TEASER_WIDTH)}:${String(TEASER_HEIGHT)}:force_original_aspect_ratio=increase,` +
        `crop=${String(TEASER_WIDTH)}:${String(TEASER_HEIGHT)}`
      : [
          `[0:v]scale=${String(TEASER_WIDTH)}:${String(TEASER_HEIGHT)}:force_original_aspect_ratio=decrease,setsar=1[fg]`,
          `[0:v]scale=${String(TEASER_WIDTH)}:${String(TEASER_HEIGHT)}:force_original_aspect_ratio=increase,` +
            `crop=${String(TEASER_WIDTH)}:${String(TEASER_HEIGHT)},gblur=sigma=20[bg]`,
          `[bg][fg]overlay=(W-w)/2:(H-h)/2,format=yuv420p`,
        ].join(";");

  await execFileAsync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-y",
    "-ss",
    String(input.startSeconds),
    "-i",
    input.inputPath,
    "-t",
    String(TEASER_DURATION_SECONDS),
    ...(fills ? ["-vf", filter] : ["-filter_complex", filter]),
    "-c:v",
    "libx264",
    "-profile:v",
    "baseline",
    "-level",
    "3.1",
    "-pix_fmt",
    "yuv420p",
    "-b:v",
    `${String(TEASER_VIDEO_KBPS)}k`,
    "-maxrate",
    `${String(Math.round(TEASER_VIDEO_KBPS * 1.1))}k`,
    "-bufsize",
    `${String(TEASER_VIDEO_KBPS * 2)}k`,
    "-c:a",
    "aac",
    "-b:a",
    `${String(TEASER_AUDIO_KBPS)}k`,
    "-movflags",
    "+faststart",
    // Hard backstop on top of the bitrate budget above.
    "-fs",
    String(TEASER_MAX_BYTES),
    input.outputPath,
  ]);
}

/**
 * 13.9: an embedded subtitle stream (mov_text, SubRip, WebVTT...) as a
 * WebVTT file: the English one when there are several, else the first.
 * `false` when the upload carries none, or when ffmpeg's output has no cue
 * in it; a file with nothing to show is not a caption.
 */
export async function extractCaptions(inputPath: string, outputPath: string): Promise<boolean> {
  const { stdout } = await execFileAsync("ffprobe", [
    ...["-v", "error", "-select_streams", "s"],
    ...["-show_entries", "stream=index:stream_tags=language", "-of", "csv=p=0", inputPath],
  ]);
  const languages = stdout
    .split(/\r?\n/)
    .filter((line) => line.trim() !== "")
    .map((line) => line.split(",")[1]?.trim() ?? "");
  if (languages.length === 0) return false;
  const english = languages.findIndex((language) => language === "eng" || language === "en");
  await execFileAsync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y", "-i", inputPath],
    ...["-map", `0:s:${String(Math.max(english, 0))}`, "-c:s", "webvtt", outputPath],
  ]);
  return isWebVtt(readFileSync(outputPath, "utf8"));
}

/** A WebVTT file with at least one cue timing line. */
export function isWebVtt(text: string): boolean {
  return text.startsWith("WEBVTT") && /\d{2}:\d{2}\.\d{3} --> \d{2}:\d{2}/.test(text);
}
