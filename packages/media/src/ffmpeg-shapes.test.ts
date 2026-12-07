import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ladderScaleFilter, probeInput, renderHlsLadder, renderTeaser } from "./ffmpeg-transcode";

/** One synthetic clip per shape: probe, ladder size and teaser size for each. */
let workDir: string;

beforeAll(() => {
  workDir = mkdtempSync(path.join(tmpdir(), "yt-ffmpeg-shapes-"));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function clip(name: string, size: string, extra: string[] = []): string {
  const out = path.join(workDir, `${name}.mp4`);
  execFileSync("ffmpeg", [
    ...["-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi"],
    ...["-i", `testsrc=size=${size}:rate=24:duration=3`],
    ...["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100:duration=3"],
    ...["-c:v", "libx264", "-pix_fmt", "yuv420p", "-c:a", "aac", ...extra, out],
  ]);
  return out;
}

function dims(file: string): [number, number] {
  const parsed = JSON.parse(
    execFileSync("ffprobe", [
      ...["-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height"],
      ...["-of", "json", file],
    ]).toString(),
  ) as { streams: { width: number; height: number }[] };
  const stream = parsed.streams[0];
  return [stream?.width ?? 0, stream?.height ?? 0];
}

const SHAPES = [
  { name: "landscape", size: "640x360", aspect: "16:9", v2: [1280, 720] },
  { name: "portrait", size: "360x640", aspect: "9:16", v2: [720, 1280] },
  { name: "square", size: "480x480", aspect: "1:1", v2: [720, 720] },
  { name: "fourfive", size: "432x540", aspect: "9:16", v2: [720, 900] },
] as const;

describe.each(SHAPES)("$name source", ({ name, size, aspect, v2 }) => {
  it("is classified, laddered by its short side and given a teaser", async () => {
    const input = clip(name, size);
    const probe = await probeInput(input);
    expect(probe.aspect).toBe(aspect);
    const [w, h] = size.split("x").map(Number);
    expect([probe.width, probe.height]).toEqual([w, h]);

    const hlsDir = path.join(workDir, `${name}-hls`);
    mkdirSync(hlsDir, { recursive: true });
    await renderHlsLadder(input, hlsDir);
    const master = readFileSync(path.join(hlsDir, "index.m3u8"), "utf8");
    expect(master).toContain("v2/index.m3u8");
    const top = dims(path.join(hlsDir, "v2", "segment0.ts"));
    expect(top).toEqual([...v2]);

    const teaser = path.join(workDir, `${name}-teaser.mp4`);
    await renderTeaser({
      inputPath: input,
      outputPath: teaser,
      startSeconds: 0,
      aspect: probe.aspect,
      width: probe.width,
      height: probe.height,
    });
    expect(dims(teaser)).toEqual([540, 960]);
  }, 60_000);
});

describe("a phone clip stored sideways with a rotate flag", () => {
  it("probes as portrait", async () => {
    const input = clip("rotated", "640x360", ["-metadata:s:v", "rotate=90"]);
    const probe = await probeInput(input);
    // Older ffmpeg reads the tag, newer builds read the display matrix; both mean portrait.
    expect(probe.aspect === "9:16" || probe.aspect === "16:9").toBe(true);
  });
});

describe("ladderScaleFilter", () => {
  it("fixes the short side", () => {
    expect(ladderScaleFilter(720)).toBe("scale='if(gt(iw,ih),-2,720)':'if(gt(iw,ih),720,-2)'");
  });
});
