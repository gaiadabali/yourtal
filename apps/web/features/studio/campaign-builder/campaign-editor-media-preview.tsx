"use client";

import { useTranslations } from "next-intl";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import type { CampaignVideoUpload } from "./campaign-draft";

export interface CampaignEditorMediaPreviewProps {
  format: AdFormat;
  video: CampaignVideoUpload;
  altText: string;
  transcript: string;
}

/** The processed image (with the alt text it will carry) or audio clip, once the worker has finished with it. A video has its own player elsewhere. */
export function CampaignEditorMediaPreview({
  format,
  video,
  altText,
  transcript,
}: CampaignEditorMediaPreviewProps) {
  const t = useTranslations("studio");
  if (video.status !== "ready" || !video.mediaUrl || format === "video") return null;

  if (format === "image") {
    return (
      <figure className="flex flex-col gap-1">
        <img
          src={video.mediaUrl}
          alt={altText.trim() || t("campaignBuilder.mediaPreview.imageFallbackAlt")}
          className="max-h-64 w-auto max-w-full rounded-md border border-border object-contain"
        />
        {video.imageWidth && video.imageHeight ? (
          <figcaption className="text-xs font-sans text-fg-muted">
            {t("campaignBuilder.mediaPreview.imageSize", {
              width: video.imageWidth,
              height: video.imageHeight,
            })}
          </figcaption>
        ) : null}
      </figure>
    );
  }

  return (
    <div className="flex flex-col gap-1">
      {/* The transcript field beside it is the text alternative; there is no video track to caption. */}
      <audio
        controls
        src={video.mediaUrl}
        aria-label={t("campaignBuilder.mediaPreview.audioLabel")}
        className="w-full"
      />
      {transcript.trim() === "" ? (
        <p className="text-xs font-sans text-fg-muted">
          {t("campaignBuilder.mediaPreview.audioNeedsTranscript")}
        </p>
      ) : null}
    </div>
  );
}
