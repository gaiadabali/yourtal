import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { StaticFileRefusal, prepareStatic } from "./transcode-static";

/**
 * Real ffmpeg, no storage or database: the judgement and rendering half of the
 * image/audio path (the upload half is the same `putMediaOutput` the video path uses).
 */
function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
}

describe("prepareStatic", () => {
  let dir = "";
  const file = (name: string) => path.join(dir, name);
  const out = (name: string) => {
    const work = path.join(dir, `work-${name}`);
    mkdirSync(work, { recursive: true });
    return work;
  };

  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yt-static-job-"));
    ffmpeg(["-f", "lavfi", "-i", "testsrc=s=1600x900:d=1", "-frames:v", "1", file("wide.png")]);
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "testsrc=s=1080x1350:d=1",
      "-frames:v",
      "1",
      file("portrait.jpg"),
    ]);
    ffmpeg(["-f", "lavfi", "-i", "testsrc=s=1200x1200:d=1", "-frames:v", "1", file("square.png")]);
    ffmpeg(["-f", "lavfi", "-i", "testsrc=s=400x400:d=1", "-frames:v", "1", file("small.png")]);
    ffmpeg(["-f", "lavfi", "-i", "testsrc=s=800x800:d=1", "-t", "1", file("anim.gif")]);
    ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=15", "-ar", "22050", file("ok.mp3")]);
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=4",
      "-ar",
      "8000",
      file("short.wav"),
    ]);
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "sine=frequency=440:duration=305",
      "-ar",
      "8000",
      file("long.wav"),
    ]);
    ffmpeg(["-f", "lavfi", "-i", "testsrc=s=320x240:d=12", "-an", file("silent.mp4")]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("prepares a landscape and a portrait image: display copy, posters, shape bucket and size", async () => {
    const wide = await prepareStatic("image", file("wide.png"), out("wide"));
    expect(wide).toMatchObject({ format: "image", width: 1600, height: 900, posterAspect: "16:9" });
    expect(wide.posters).toHaveLength(3);
    expect(wide.mediaBytes).toBeGreaterThan(0);
    const portrait = await prepareStatic("image", file("portrait.jpg"), out("portrait"));
    expect(portrait).toMatchObject({ width: 1080, height: 1350, posterAspect: "9:16" });
    const square = await prepareStatic("image", file("square.png"), out("square"));
    expect(square).toMatchObject({ width: 1200, height: 1200, posterAspect: "1:1" });
  });

  it("refuses a small picture and a GIF with a message the author can act on", async () => {
    await expect(prepareStatic("image", file("small.png"), out("small"))).rejects.toMatchObject({
      problem: "image_too_small",
    });
    await expect(prepareStatic("image", file("anim.gif"), out("gif"))).rejects.toBeInstanceOf(
      StaticFileRefusal,
    );
  });

  it("prepares audio: AAC copy, its length, and a waveform poster", async () => {
    const audio = await prepareStatic("audio", file("ok.mp3"), out("ok"));
    expect(audio).toMatchObject({ format: "audio", durationSeconds: 15, posterAspect: "16:9" });
    expect(audio.mediaPath.endsWith("audio.m4a")).toBe(true);
    expect(audio.posters).toHaveLength(3);
  });

  it("refuses audio that is too short, too long, or not audio at all", async () => {
    await expect(prepareStatic("audio", file("short.wav"), out("short"))).rejects.toMatchObject({
      problem: "audio_too_short",
    });
    await expect(prepareStatic("audio", file("long.wav"), out("long"))).rejects.toMatchObject({
      problem: "audio_too_long",
    });
    await expect(prepareStatic("audio", file("silent.mp4"), out("silent"))).rejects.toMatchObject({
      problem: "not_audio",
    });
  });
});
