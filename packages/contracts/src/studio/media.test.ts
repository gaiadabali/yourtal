import { describe, expect, it } from "vitest";
import {
  MEDIA_UPLOAD_MAX_SIZE_BYTES,
  initiateMediaUploadRequestSchema,
  maxUploadBytesFor,
  mediaReadyCallbackRequestSchema,
  mediaTranscodeJobSchema,
} from "./media";

const campaignId = "00000000-0000-4000-8000-000000000001";

describe("media upload request", () => {
  it("accepts image and audio types as well as video", () => {
    for (const contentType of [
      "video/mp4",
      "image/png",
      "image/webp",
      "audio/mpeg",
      "audio/x-m4a",
    ]) {
      expect(
        initiateMediaUploadRequestSchema.safeParse({
          campaignId,
          filename: "file",
          contentType,
          sizeBytes: 1_000,
        }).success,
      ).toBe(true);
    }
    expect(
      initiateMediaUploadRequestSchema.safeParse({
        campaignId,
        filename: "file.gif",
        contentType: "image/gif",
        sizeBytes: 1_000,
      }).success,
    ).toBe(false);
  });

  it("limits each format on its own", () => {
    expect(maxUploadBytesFor("image/jpeg")).toBe(10 * 1024 * 1024);
    expect(maxUploadBytesFor("audio/wav")).toBe(100 * 1024 * 1024);
    expect(maxUploadBytesFor("video/webm")).toBe(MEDIA_UPLOAD_MAX_SIZE_BYTES);
  });
});

describe("media job and ready callback", () => {
  it("treats a queued job with no format as a video", () => {
    const job = mediaTranscodeJobSchema.parse({
      assetId: campaignId,
      rawObjectKey: "raw/x/source.mp4",
      teaserStartSeconds: 0,
    });
    expect(job.format).toBe("video");
  });

  it("accepts the image/audio ready callback and still refuses a video with no stream", () => {
    const base = {
      status: "ready_static",
      mediaUrl: "https://media.test/posters/x.display.webp",
      bytes: 1234,
      posterUrl: "https://media.test/posters/x.jpg",
      posterVariants: [],
    };
    expect(
      mediaReadyCallbackRequestSchema.safeParse({
        ...base,
        format: "image",
        width: 800,
        height: 600,
      }).success,
    ).toBe(true);
    expect(
      mediaReadyCallbackRequestSchema.safeParse({ ...base, format: "audio", durationSeconds: 30 })
        .success,
    ).toBe(true);
    expect(mediaReadyCallbackRequestSchema.safeParse({ ...base, format: "video" }).success).toBe(
      false,
    );
    expect(
      mediaReadyCallbackRequestSchema.safeParse({ status: "ready", durationSeconds: 5 }).success,
    ).toBe(false);
  });
});
