"use client";

import type { ReactNode } from "react";
import { useTranslations } from "next-intl";
import { PARTICIPATION_CHANNELS } from "@yourtal/contracts/participation";
import { NativeSelect } from "@yourtal/ui/native-select";

export interface CampaignEditorParticipationProps {
  channel: string;
  onChange: (channel: string) => void;
  disabled?: boolean;
  /** The codes panel: shown for every channel except online. */
  children?: ReactNode;
}

/** How people take part in this campaign: the in-app watch, or one of the ways a code proves it. */
export function CampaignEditorParticipation({
  channel,
  onChange,
  disabled,
  children,
}: CampaignEditorParticipationProps) {
  const t = useTranslations("participation");
  return (
    <div className="flex flex-col gap-4">
      <NativeSelect
        label={t("studio.channelLabel")}
        helpText={t("studio.channelHelp")}
        value={channel}
        disabled={disabled === true}
        onChange={(event) => onChange(event.target.value)}
      >
        {PARTICIPATION_CHANNELS.map((code) => (
          <option key={code} value={code}>
            {t(`channels.${code}`)}
          </option>
        ))}
      </NativeSelect>
      {channel === "online" ? null : children}
    </div>
  );
}
