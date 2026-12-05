import { describe, expect, it } from "vitest";
import { classifyAspect, displaySize, teaserFillsCanvas } from "./video-shape";

describe("classifyAspect", () => {
  it.each([
    [1920, 1080, "16:9"],
    [1280, 720, "16:9"],
    [1440, 1080, "16:9"], // 4:3 is landscape
    [2560, 1080, "16:9"], // 21:9
    [1080, 1920, "9:16"],
    [1080, 1350, "9:16"], // 4:5
    [810, 1080, "9:16"], // 3:4
    [1080, 1080, "1:1"],
    [1080, 1000, "1:1"],
    [1000, 1080, "1:1"],
    [1080, 1200, "1:1"], // 0.9: inside the band
    [1080, 1201, "9:16"],
    [1188, 1080, "1:1"], // 1.1: inside the band
    [1189, 1080, "16:9"],
  ] as const)("%i x %i is %s", (width, height, expected) => {
    expect(classifyAspect(width, height)).toBe(expected);
  });
});

describe("displaySize", () => {
  it("passes an upright clip through", () => {
    expect(displaySize({ width: 1920, height: 1080 })).toEqual({ width: 1920, height: 1080 });
  });

  it("swaps a landscape file rotated by 90 or -90 degrees into portrait", () => {
    expect(displaySize({ width: 1920, height: 1080, rotation: -90 })).toEqual({
      width: 1080,
      height: 1920,
    });
    expect(displaySize({ width: 1920, height: 1080, rotation: 90 })).toEqual({
      width: 1080,
      height: 1920,
    });
  });

  it("leaves a 180 degree rotation alone", () => {
    expect(displaySize({ width: 1920, height: 1080, rotation: 180 })).toEqual({
      width: 1920,
      height: 1080,
    });
  });

  it("stretches anamorphic pixels to the shape a viewer sees", () => {
    // 1440x1080 with 4:3 pixels displays as 1920x1080.
    expect(displaySize({ width: 1440, height: 1080, sampleAspectRatio: "4:3" })).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(displaySize({ width: 1920, height: 1080, sampleAspectRatio: "0:1" })).toEqual({
      width: 1920,
      height: 1080,
    });
  });

  it("makes both sides even", () => {
    expect(displaySize({ width: 1081, height: 1919 })).toEqual({ width: 1080, height: 1918 });
  });
});

describe("teaserFillsCanvas", () => {
  it("crops only a true vertical clip", () => {
    expect(teaserFillsCanvas(1080, 1920)).toBe(true);
    expect(teaserFillsCanvas(1080, 1350)).toBe(false);
    expect(teaserFillsCanvas(1080, 1080)).toBe(false);
    expect(teaserFillsCanvas(1920, 1080)).toBe(false);
  });
});
