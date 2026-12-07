import { describe, expect, it } from "vitest";
import {
  AD_UPLOAD_CONTENT_TYPES,
  AUDIO_LIMITS,
  IMAGE_LIMITS,
  accessibilityTextProblem,
  adFormatForContentType,
  checkAudioFacts,
  checkImageFacts,
  checkUploadRequest,
  describeAdFileProblem,
  extensionForContentType,
} from "./ad-format";

describe("ad format by content type", () => {
  it("maps every accepted type to a format and an extension", () => {
    for (const type of AD_UPLOAD_CONTENT_TYPES) {
      expect(adFormatForContentType(type)).not.toBeNull();
      expect(extensionForContentType(type)).toMatch(/^[a-z0-9]{3,4}$/);
    }
    expect(adFormatForContentType("image/png")).toBe("image");
    expect(adFormatForContentType("audio/mpeg")).toBe("audio");
    expect(adFormatForContentType("video/mp4")).toBe("video");
  });

  it("refuses anything else, including look-alikes", () => {
    for (const type of [
      "image/gif",
      "image/svg+xml",
      "audio/ogg",
      "application/pdf",
      "text/html",
    ]) {
      expect(adFormatForContentType(type)).toBeNull();
      expect(checkUploadRequest(type, 1_000)).toBe("unsupported_type");
    }
  });
});

describe("upload size limits", () => {
  it("applies the limit of the file's own format", () => {
    expect(checkUploadRequest("image/jpeg", IMAGE_LIMITS.maxBytes)).toBeNull();
    expect(checkUploadRequest("image/jpeg", IMAGE_LIMITS.maxBytes + 1)).toBe("too_large");
    expect(checkUploadRequest("audio/wav", AUDIO_LIMITS.maxBytes)).toBeNull();
    expect(checkUploadRequest("audio/wav", AUDIO_LIMITS.maxBytes + 1)).toBe("too_large");
    // Video keeps its own (larger) limit, enforced by the media request schema.
    expect(checkUploadRequest("video/mp4", IMAGE_LIMITS.maxBytes + 1)).toBeNull();
  });
});

describe("image dimensions", () => {
  it("accepts portrait, landscape and square within the limits", () => {
    expect(checkImageFacts({ width: 1080, height: 1920 })).toBeNull();
    expect(checkImageFacts({ width: 1920, height: 1080 })).toBeNull();
    expect(checkImageFacts({ width: 1080, height: 1080 })).toBeNull();
  });

  it("refuses a small, an oversized or an unreadable picture", () => {
    expect(checkImageFacts({ width: 599, height: 1200 })).toBe("image_too_small");
    expect(checkImageFacts({ width: 6001, height: 800 })).toBe("image_too_large");
    expect(checkImageFacts({ width: 5000, height: 5000 })).toBe("image_too_large");
    expect(checkImageFacts({ width: 0, height: 0 })).toBe("not_image");
  });
});

describe("audio facts", () => {
  it("needs an audio stream and a length within the limits", () => {
    expect(checkAudioFacts({ durationSeconds: 30, hasAudioStream: true })).toBeNull();
    expect(checkAudioFacts({ durationSeconds: 30, hasAudioStream: false })).toBe("not_audio");
    expect(checkAudioFacts({ durationSeconds: 9, hasAudioStream: true })).toBe("audio_too_short");
    expect(checkAudioFacts({ durationSeconds: 301, hasAudioStream: true })).toBe("audio_too_long");
    expect(checkAudioFacts({ durationSeconds: 10, hasAudioStream: true })).toBeNull();
    expect(checkAudioFacts({ durationSeconds: 300, hasAudioStream: true })).toBeNull();
  });

  it("words every problem", () => {
    for (const problem of [
      "unsupported_type",
      "too_large",
      "image_too_small",
      "image_too_large",
      "audio_too_short",
      "audio_too_long",
      "not_audio",
      "not_image",
    ] as const) {
      expect(describeAdFileProblem(problem).length).toBeGreaterThan(10);
    }
  });
});

describe("alt text and transcript", () => {
  it("is not needed for video", () => {
    expect(accessibilityTextProblem("video", null)).toBeNull();
  });

  it("is required for an image (alt text) and for audio (transcript)", () => {
    expect(accessibilityTextProblem("image", null)).toBe("missing");
    expect(accessibilityTextProblem("image", "   ")).toBe("missing");
    expect(accessibilityTextProblem("image", "Cat")).toBe("too_short");
    expect(accessibilityTextProblem("image", "A cup of flat white on a marble bench")).toBeNull();
    expect(accessibilityTextProblem("image", "x".repeat(IMAGE_LIMITS.altTextMax + 1))).toBe(
      "too_long",
    );
    expect(accessibilityTextProblem("audio", "")).toBe("missing");
    expect(accessibilityTextProblem("audio", "Too short")).toBe("too_short");
    expect(
      accessibilityTextProblem("audio", "Welcome to our cafe, where every cup is poured."),
    ).toBeNull();
  });
});
