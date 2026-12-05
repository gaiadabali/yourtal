"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { AD_FORMATS, AUDIO_LIMITS, IMAGE_LIMITS } from "@yourtal/contracts/campaign/ad-format";
import { Button } from "@yourtal/ui/button";
import { Card, CardContent } from "@yourtal/ui/card";
import { ChoiceCard } from "@yourtal/ui/choice-card";
import { Input } from "@yourtal/ui/input";
import type { NewCampaignChoice } from "./campaign-format";
import { SHORT_MAX_SECONDS, choiceForFormat, choiceIsValid, lengthBounds } from "./campaign-format";

export interface CampaignNewPanelProps {
  onCreate: (choice: NewCampaignChoice) => void;
  onCancel: () => void;
  busy?: boolean;
}

const MB = 1024 * 1024;

/**
 * Starting a campaign: what the creative is (video, image or audio) and, for a video, whether it
 * is a Short. The choice is fixed afterwards, because the upload has to match it. An image or
 * audio ad can never be a Short, so that option is not offered for them.
 */
export function CampaignNewPanel({ onCreate, onCancel, busy = false }: CampaignNewPanelProps) {
  const t = useTranslations("studio");
  const [choice, setChoice] = useState<NewCampaignChoice>(choiceForFormat("video"));
  const [lengthText, setLengthText] = useState(String(choice.durationSeconds));
  const bounds = lengthBounds(choice.format);
  const lengthNumber = Number(lengthText);
  const effective: NewCampaignChoice =
    bounds === null ? choice : { ...choice, durationSeconds: lengthNumber };
  const lengthInvalid = bounds !== null && !choiceIsValid(effective);

  function pickFormat(format: AdFormat) {
    const next = choiceForFormat(format);
    setChoice(next);
    setLengthText(String(next.durationSeconds));
  }

  const limitValues = {
    imageMinView: IMAGE_LIMITS.minViewSeconds,
    imageMaxView: IMAGE_LIMITS.maxViewSeconds,
    imageMb: IMAGE_LIMITS.maxBytes / MB,
    audioMin: AUDIO_LIMITS.minSeconds,
    audioMax: AUDIO_LIMITS.maxSeconds,
    audioMb: AUDIO_LIMITS.maxBytes / MB,
    shortMax: SHORT_MAX_SECONDS,
  };

  return (
    <Card>
      <CardContent className="flex flex-col gap-4 p-4">
        <fieldset className="flex flex-col gap-2">
          <legend className="text-sm font-sans font-semibold text-fg">
            {t("campaignBuilder.format.legend")}
          </legend>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            {AD_FORMATS.map((format) => (
              <ChoiceCard
                key={format}
                name="campaign-format"
                value={format}
                title={t(`campaignBuilder.format.option.${format}`)}
                description={t(`campaignBuilder.format.help.${format}`, limitValues)}
                checked={choice.format === format}
                onChange={() => pickFormat(format)}
              />
            ))}
          </div>
        </fieldset>

        {choice.format === "video" ? (
          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm font-sans font-semibold text-fg">
              {t("campaignBuilder.format.lengthLegend")}
            </legend>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              {(["long_form", "quick"] as const).map((kind) => (
                <ChoiceCard
                  key={kind}
                  name="campaign-kind"
                  value={kind}
                  title={t(`campaignBuilder.format.kind.${kind}`)}
                  description={t(`campaignBuilder.format.kindHelp.${kind}`, limitValues)}
                  checked={choice.kind === kind}
                  onChange={() => setChoice({ ...choice, kind })}
                />
              ))}
            </div>
          </fieldset>
        ) : (
          <Input
            label={t(`campaignBuilder.format.lengthLabel.${choice.format}`)}
            type="number"
            inputMode="numeric"
            min={bounds?.min ?? 0}
            max={bounds?.max ?? 0}
            value={lengthText}
            onChange={(event) => setLengthText(event.target.value)}
            helpText={t(`campaignBuilder.format.lengthHelp.${choice.format}`, limitValues)}
            {...(lengthInvalid
              ? {
                  errorMessage: t("campaignBuilder.format.lengthInvalid", {
                    min: bounds.min,
                    max: bounds.max,
                  }),
                }
              : {})}
          />
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            disabled={busy || lengthInvalid}
            onClick={() => onCreate(effective)}
          >
            {t("campaignBuilder.format.create")}
          </Button>
          <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>
            {t("campaignBuilder.format.cancel")}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
