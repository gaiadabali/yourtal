"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import {
  AUDIO_LIMITS,
  IMAGE_LIMITS,
  accessibilityTextProblem,
} from "@yourtal/contracts/campaign/ad-format";
import { Textarea } from "@yourtal/ui/textarea";

export interface CampaignEditorAccessibleTextProps {
  /** An image needs alt text, audio a transcript; a video needs neither (this renders nothing). */
  format: AdFormat;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean | undefined;
}

/**
 * The text that makes an image or audio ad usable without sight or hearing. Required before
 * review: the readiness checklist and the API both refuse a draft without it. The problem is
 * shown once the author has left the field (or typed something), never on a fresh empty one.
 */
export function CampaignEditorAccessibleText({
  format,
  value,
  onChange,
  disabled,
}: CampaignEditorAccessibleTextProps) {
  const t = useTranslations("studio");
  const [touched, setTouched] = useState(false);
  if (format === "video") return null;

  const isImage = format === "image";
  const limits = isImage
    ? { min: IMAGE_LIMITS.altTextMin, max: IMAGE_LIMITS.altTextMax }
    : { min: AUDIO_LIMITS.transcriptMin, max: AUDIO_LIMITS.transcriptMax };
  const problem = accessibilityTextProblem(format, value);
  const showProblem = problem !== null && (touched || value.length > 0);
  const kind = isImage ? "altText" : "transcript";

  return (
    <Textarea
      label={t(`campaignBuilder.accessibleText.${kind}.label`)}
      required
      disabled={disabled}
      rows={isImage ? 3 : 8}
      maxLength={limits.max}
      value={value}
      onChange={(event) => onChange(event.target.value)}
      onBlur={() => setTouched(true)}
      helpText={t(`campaignBuilder.accessibleText.${kind}.help`, {
        count: value.length,
        min: limits.min,
        max: limits.max,
      })}
      {...(showProblem
        ? {
            errorMessage: t(`campaignBuilder.accessibleText.${kind}.${problem}`, {
              min: limits.min,
              max: limits.max,
            }),
          }
        : {})}
    />
  );
}
