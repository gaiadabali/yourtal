import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  audioNormaliseArgs,
  imageDisplayArgs,
  judgeAudioProbe,
  judgeImageProbe,
  parseStaticProbe,
  probeStatic,
  renderAudio,
  renderAudioPoster,
  renderImageDisplay,
} from "./static-media";
import { adAudioObjectKey, adImageObjectKey } from "./studio-media";

function ffmpeg(args: string[]): void {
  execFileSync("ffmpeg", ["-hide_banner", "-loglevel", "error", "-y", ...args]);
}

describe("static media judgement (no ffmpeg)", () => {
  const png = parseStaticProbe(
    JSON.stringify({
      streams: [{ codec_type: "video", codec_name: "png", width: 800, height: 600 }],
      format: { duration: "0.04" },
    }),
  );

  it("accepts one still picture in an accepted codec", () => {
    expect(judgeImageProbe(png)).toEqual({ ok: true, width: 800, height: 600 });
  });

  it("refuses a GIF, a video and a file with audio, whatever type the upload claimed", () => {
    const gif = parseStaticProbe(
      JSON.stringify({
        streams: [{ codec_type: "video", codec_name: "gif", width: 800, height: 800 }],
      }),
    );
    expect(judgeImageProbe(gif)).toEqual({ ok: false, problem: "not_image" });
    const withAudio = parseStaticProbe(
      JSON.stringify({
        streams: [
          { codec_type: "video", codec_name: "png", width: 800, height: 600 },
          { codec_type: "audio", codec_name: "aac" },
        ],
      }),
    );
    expect(judgeImageProbe(withAudio)).toEqual({ ok: false, problem: "not_image" });
    expect(judgeImageProbe(parseStaticProbe("{}"))).toEqual({ ok: false, problem: "not_image" });
  });

  it("accepts audio with cover art, refuses audio that hides a moving picture", () => {
    const withCover = parseStaticProbe(
      JSON.stringify({
        streams: [
          { codec_type: "audio", codec_name: "mp3" },
          { codec_type: "video", codec_name: "mjpeg", disposition: { attached_pic: 1 } },
        ],
        format: { duration: "31.2" },
      }),
    );
    expect(judgeAudioProbe(withCover)).toEqual({ hasAudioStream: true, durationSeconds: 31 });
    const hidden = parseStaticProbe(
      JSON.stringify({
        streams: [
          { codec_type: "audio", codec_name: "aac" },
          { codec_type: "video", codec_name: "h264", disposition: { attached_pic: 0 } },
        ],
        format: { duration: "30" },
      }),
    );
    expect(judgeAudioProbe(hidden).hasAudioStream).toBe(false);
  });

  it("strips metadata and drops the picture from the audio", () => {
    expect(imageDisplayArgs("in.png", "out.webp")).toContain("-map_metadata");
    expect(audioNormaliseArgs("in.wav", "out.m4a")).toEqual(expect.arrayContaining(["-vn", "aac"]));
  });

  it("keeps the files under the prefixes the public proxy already serves", () => {
    const id = "00000000-0000-4000-8000-0000000000aa";
    expect(adImageObjectKey(id)).toBe(`posters/${id}.display.webp`);
    expect(adAudioObjectKey(id)).toBe(`teasers/${id}.m4a`);
  });
});

describe("static media rendering (real ffmpeg)", () => {
  let dir = "";
  beforeAll(() => {
    dir = mkdtempSync(path.join(tmpdir(), "yt-static-"));
    ffmpeg([
      "-f",
      "lavfi",
      "-i",
      "testsrc=s=3000x2000:d=1",
      "-frames:v",
      "1",
      path.join(dir, "big.png"),
    ]);
    ffmpeg(["-f", "lavfi", "-i", "sine=frequency=440:duration=12", path.join(dir, "tone.wav")]);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it("probes, shrinks an image to at most 2048 px and re-reads it as an accepted picture", async () => {
    const source = path.join(dir, "big.png");
    expect(judgeImageProbe(await probeStatic(source))).toEqual({
      ok: true,
      width: 3000,
      height: 2000,
    });
    const out = path.join(dir, "display.webp");
    await renderImageDisplay(source, out);
    const verdict = judgeImageProbe(await probeStatic(out));
    expect(verdict).toEqual({ ok: true, width: 2048, height: 1366 });
  });

  it("normalises audio to AAC and draws a 16:9 waveform poster", async () => {
    const source = path.join(dir, "tone.wav");
    expect(judgeAudioProbe(await probeStatic(source))).toEqual({
      hasAudioStream: true,
      durationSeconds: 12,
    });
    const out = path.join(dir, "audio.m4a");
    await renderAudio(source, out);
    expect(judgeAudioProbe(await probeStatic(out)).hasAudioStream).toBe(true);
    expect(statSync(out).size).toBeLessThan(statSync(source).size);
    const poster = path.join(dir, "poster.png");
    await renderAudioPoster(source, poster);
    expect(judgeImageProbe(await probeStatic(poster))).toEqual({
      ok: true,
      width: 1280,
      height: 720,
    });
  });
});
