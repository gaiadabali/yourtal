import { describe, expect, it, vi } from "vitest";
import { AUDIO_LIMITS, IMAGE_LIMITS } from "@yourtal/contracts/campaign/ad-format";
import type { FileProbes } from "./media-file-checks";
import { deepFileCheck, quickFileCheck } from "./media-file-checks";

function file(type: string, name = "f") {
  return new File(["x"], name, { type });
}

function probes(overrides: Partial<FileProbes> = {}): FileProbes {
  return {
    imageSize: vi.fn().mockResolvedValue({ width: 1200, height: 800 }),
    audioSeconds: vi.fn().mockResolvedValue(60),
    ...overrides,
  };
}

describe("quickFileCheck (type and size, before anything is read)", () => {
  it("refuses a type the API does not take", () => {
    expect(quickFileCheck({ type: "application/pdf", size: 10 }, "image")).toBe("unsupported_type");
    expect(quickFileCheck({ type: "image/gif", size: 10 }, "image")).toBe("unsupported_type");
  });

  it("refuses an image or audio file over its size limit", () => {
    expect(quickFileCheck({ type: "image/png", size: IMAGE_LIMITS.maxBytes + 1 }, "image")).toBe(
      "too_large",
    );
    expect(quickFileCheck({ type: "audio/mpeg", size: AUDIO_LIMITS.maxBytes + 1 }, "audio")).toBe(
      "too_large",
    );
    expect(quickFileCheck({ type: "image/png", size: IMAGE_LIMITS.maxBytes }, "image")).toBeNull();
  });

  it("refuses a file of another format than the campaign's", () => {
    expect(quickFileCheck({ type: "audio/mpeg", size: 10 }, "image")).toBe("wrong_format");
    expect(quickFileCheck({ type: "video/mp4", size: 10 }, "audio")).toBe("wrong_format");
    expect(quickFileCheck({ type: "image/webp", size: 10 }, "video")).toBe("wrong_format");
  });

  it("passes a video of any size (the 500 MB ceiling is the server's)", () => {
    expect(quickFileCheck({ type: "video/mp4", size: 400 * 1024 * 1024 }, "video")).toBeNull();
  });
});

describe("deepFileCheck: images", () => {
  it("refuses a picture whose shorter side is under the minimum", async () => {
    const small = probes({
      imageSize: vi
        .fn()
        .mockResolvedValue({ width: 2000, height: IMAGE_LIMITS.minShortSidePx - 1 }),
    });
    expect(await deepFileCheck(file("image/png"), "image", small)).toBe("image_too_small");
  });

  it("refuses a picture past the maximum side or pixel count", async () => {
    const huge = probes({
      imageSize: vi.fn().mockResolvedValue({ width: IMAGE_LIMITS.maxSidePx + 1, height: 800 }),
    });
    expect(await deepFileCheck(file("image/png"), "image", huge)).toBe("image_too_large");
  });

  it("refuses a file the browser cannot decode as a picture", async () => {
    const broken = probes({ imageSize: vi.fn().mockResolvedValue(null) });
    expect(await deepFileCheck(file("image/png"), "image", broken)).toBe("not_image");
  });

  it("passes a picture inside the limits", async () => {
    expect(await deepFileCheck(file("image/jpeg"), "image", probes())).toBeNull();
  });
});

describe("deepFileCheck: audio", () => {
  it("refuses a clip shorter than the minimum and longer than the maximum", async () => {
    const short = probes({ audioSeconds: vi.fn().mockResolvedValue(AUDIO_LIMITS.minSeconds - 1) });
    const long = probes({ audioSeconds: vi.fn().mockResolvedValue(AUDIO_LIMITS.maxSeconds + 1) });
    expect(await deepFileCheck(file("audio/mpeg"), "audio", short)).toBe("audio_too_short");
    expect(await deepFileCheck(file("audio/mpeg"), "audio", long)).toBe("audio_too_long");
  });

  it("passes a clip inside the limits, at both edges", async () => {
    for (const seconds of [AUDIO_LIMITS.minSeconds, AUDIO_LIMITS.maxSeconds]) {
      const edge = probes({ audioSeconds: vi.fn().mockResolvedValue(seconds) });
      expect(await deepFileCheck(file("audio/wav"), "audio", edge)).toBeNull();
    }
  });

  it("lets a clip through when the browser cannot read its length (the server measures it)", async () => {
    const unknown = probes({ audioSeconds: vi.fn().mockResolvedValue(null) });
    expect(await deepFileCheck(file("audio/mp4"), "audio", unknown)).toBeNull();
  });
});

describe("deepFileCheck: video", () => {
  it("reads nothing", async () => {
    const p = probes();
    expect(await deepFileCheck(file("video/mp4"), "video", p)).toBeNull();
    expect(p.imageSize).not.toHaveBeenCalled();
    expect(p.audioSeconds).not.toHaveBeenCalled();
  });
});
