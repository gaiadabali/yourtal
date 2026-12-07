import { describe, expect, it } from "vitest";
import { longMerchantNameCampaignFixture } from "@yourtal/contracts/campaign/mock";
import type { Campaign } from "@yourtal/contracts/campaign";
import { publicLocaleConfig } from "@/features/public/public-locale";
import { computeOpenViewCopy } from "./open-view-copy";

function copyFor(format: "video" | "image" | "audio", locale: "au" | "id") {
  const campaign: Campaign = { ...longMerchantNameCampaignFixture, format };
  return computeOpenViewCopy(campaign, 0, publicLocaleConfig(locale));
}

describe("computeOpenViewCopy by format", () => {
  it("never calls an image or an audio clip a video", () => {
    for (const locale of ["au", "id"] as const) {
      for (const format of ["image", "audio"] as const) {
        const copy = copyFor(format, locale);
        for (const text of [
          copy.eyebrow,
          copy.breadcrumbLabel,
          copy.foregoneRewardNotice,
          copy.finishedBody,
          copy.startingLabel,
          copy.startFailedBody,
          copy.concurrentSessionBody,
        ]) {
          expect(text).not.toMatch(/video/i);
        }
      }
    }
  });

  it("keeps the video wording for a video", () => {
    expect(copyFor("video", "au").foregoneRewardNotice).toMatch(/video/i);
  });
});
