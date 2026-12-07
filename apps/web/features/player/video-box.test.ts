import { describe, expect, it } from "vitest";
import { levelShortSide, maxHeightFor, posterFitFor, videoBoxStyle, videoRatio } from "./video-box";

describe("videoRatio", () => {
  it("uses the bucket when the picture size is unknown", () => {
    expect(videoRatio({ aspect: "16:9" })).toBeCloseTo(16 / 9);
    expect(videoRatio({ aspect: "9:16", videoWidth: null, videoHeight: null })).toBeCloseTo(9 / 16);
    expect(videoRatio({ aspect: "1:1" })).toBe(1);
  });

  it("prefers the real size, so 4:5 and 4:3 are exact", () => {
    expect(videoRatio({ aspect: "9:16", videoWidth: 1080, videoHeight: 1350 })).toBeCloseTo(0.8);
    expect(videoRatio({ aspect: "16:9", videoWidth: 1440, videoHeight: 1080 })).toBeCloseTo(4 / 3);
  });

  it("clamps an extreme shape", () => {
    expect(videoRatio({ aspect: "16:9", videoWidth: 5000, videoHeight: 500 })).toBe(2.4);
    expect(videoRatio({ aspect: "9:16", videoWidth: 100, videoHeight: 1000 })).toBe(0.4);
  });
});

describe("videoBoxStyle", () => {
  it("lets a landscape video fill the width", () => {
    const style = videoBoxStyle({ aspect: "16:9" });
    expect(style.aspectRatio).toBe("1.7778 / 1");
    expect(style.width).toBe("min(100%, calc(80svh * 1.7778))");
  });

  it("narrows a portrait video so it never outgrows the screen height", () => {
    const style = videoBoxStyle({ aspect: "9:16" });
    expect(style.aspectRatio).toBe("0.5625 / 1");
    expect(style.width).toBe("min(100%, calc(78svh * 0.5625))");
  });

  it("makes a square video square and shorter than a portrait one", () => {
    const style = videoBoxStyle({ aspect: "1:1" });
    expect(style.aspectRatio).toBe("1 / 1");
    expect(style.width).toBe("min(100%, calc(70svh * 1))");
    expect(style.marginInline).toBe("auto");
  });

  it("caps heights by shape", () => {
    expect(maxHeightFor(0.5625)).toBe("78svh");
    expect(maxHeightFor(1)).toBe("70svh");
    expect(maxHeightFor(1.78)).toBe("80svh");
  });
});

describe("posterFitFor", () => {
  it("covers only a 16:9 poster", () => {
    expect(posterFitFor({ aspect: "16:9" })).toBe("cover");
    expect(posterFitFor({ aspect: "16:9", videoWidth: 1440, videoHeight: 1080 })).toBe("contain");
    expect(posterFitFor({ aspect: "9:16" })).toBe("contain");
    expect(posterFitFor({ aspect: "1:1" })).toBe("contain");
  });
});

describe("levelShortSide", () => {
  it("names a rendition by its short side in every orientation", () => {
    expect(levelShortSide({ width: 1280, height: 720 })).toBe(720);
    expect(levelShortSide({ width: 720, height: 1280 })).toBe(720);
    expect(levelShortSide({ width: 720, height: 720 })).toBe(720);
    expect(levelShortSide({ width: 0, height: 540 })).toBe(540);
  });
});
