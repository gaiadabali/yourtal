import { describe, expect, it } from "vitest";
import { adFormatRefusal } from "./ad-format-policy";

const base = { kind: "long_form" as const, durationSeconds: 8, openViewing: false };

describe("adFormatRefusal", () => {
  it("never refuses a video (the existing Short and length rules apply there)", () => {
    expect(
      adFormatRefusal({ format: "video", kind: "quick", durationSeconds: 30, openViewing: true }),
    ).toBeNull();
  });

  it("holds an image to 5-60 seconds of view time", () => {
    expect(adFormatRefusal({ ...base, format: "image", durationSeconds: 5 })).toBeNull();
    expect(adFormatRefusal({ ...base, format: "image", durationSeconds: 60 })).toBeNull();
    for (const durationSeconds of [4, 61]) {
      expect(adFormatRefusal({ ...base, format: "image", durationSeconds })).toEqual({
        type: "invalid_ad_format",
        reason: "view_time",
      });
    }
  });

  it("holds audio to 10 seconds - 5 minutes", () => {
    expect(adFormatRefusal({ ...base, format: "audio", durationSeconds: 10 })).toBeNull();
    expect(adFormatRefusal({ ...base, format: "audio", durationSeconds: 300 })).toBeNull();
    for (const durationSeconds of [9, 301]) {
      expect(adFormatRefusal({ ...base, format: "audio", durationSeconds })).toEqual({
        type: "invalid_ad_format",
        reason: "audio_length",
      });
    }
  });

  it("refuses an image or audio Short, and Open Viewing on either", () => {
    expect(adFormatRefusal({ ...base, format: "image", kind: "quick" })).toEqual({
      type: "invalid_ad_format",
      reason: "not_long_form",
    });
    expect(
      adFormatRefusal({ ...base, format: "audio", durationSeconds: 30, openViewing: true }),
    ).toEqual({
      type: "invalid_ad_format",
      reason: "open_viewing_video_only",
    });
  });
});
