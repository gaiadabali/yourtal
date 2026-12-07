import { describe, expect, it } from "vitest";
import { AUDIO_LIMITS, IMAGE_LIMITS } from "@yourtal/contracts/campaign/ad-format";
import {
  SHORT_MAX_SECONDS,
  acceptFor,
  choiceForFormat,
  choiceIsValid,
  lengthBounds,
} from "./campaign-format";

describe("choiceForFormat", () => {
  it("starts a video as a standard video, an image at its default view time, audio at a minute", () => {
    expect(choiceForFormat("video")).toEqual({
      format: "video",
      kind: "long_form",
      durationSeconds: 60,
    });
    expect(choiceForFormat("image")).toEqual({
      format: "image",
      kind: "long_form",
      durationSeconds: IMAGE_LIMITS.defaultViewSeconds,
    });
    expect(choiceForFormat("audio").kind).toBe("long_form");
  });
});

describe("lengthBounds", () => {
  it("reads the view time and clip length limits from the contract; a video has no length field", () => {
    expect(lengthBounds("image")).toEqual({
      min: IMAGE_LIMITS.minViewSeconds,
      max: IMAGE_LIMITS.maxViewSeconds,
    });
    expect(lengthBounds("audio")).toEqual({
      min: AUDIO_LIMITS.minSeconds,
      max: AUDIO_LIMITS.maxSeconds,
    });
    expect(lengthBounds("video")).toBeNull();
  });
});

describe("choiceIsValid", () => {
  it("never lets an image or audio ad be a Short", () => {
    expect(choiceIsValid({ format: "image", kind: "quick", durationSeconds: 8 })).toBe(false);
    expect(choiceIsValid({ format: "audio", kind: "quick", durationSeconds: 60 })).toBe(false);
  });

  it("accepts a Short only up to its length limit", () => {
    expect(
      choiceIsValid({ format: "video", kind: "quick", durationSeconds: SHORT_MAX_SECONDS }),
    ).toBe(true);
    expect(
      choiceIsValid({ format: "video", kind: "quick", durationSeconds: SHORT_MAX_SECONDS + 1 }),
    ).toBe(false);
  });

  it("holds an image's view time to 5..60 whole seconds and audio to 10..300", () => {
    const image = (durationSeconds: number) =>
      choiceIsValid({ format: "image", kind: "long_form", durationSeconds });
    expect([image(4), image(5), image(60), image(61), image(7.5)]).toEqual([
      false,
      true,
      true,
      false,
      false,
    ]);
    const audio = (durationSeconds: number) =>
      choiceIsValid({ format: "audio", kind: "long_form", durationSeconds });
    expect([audio(9), audio(10), audio(300), audio(301)]).toEqual([false, true, true, false]);
  });
});

describe("acceptFor", () => {
  it("lists the image and audio types the API takes, and any video for video", () => {
    expect(acceptFor("video")).toBe("video/*");
    expect(acceptFor("image")).toBe("image/jpeg,image/png,image/webp");
    expect(acceptFor("audio")).toBe("audio/mpeg,audio/mp4,audio/x-m4a,audio/wav,audio/x-wav");
  });
});
