import { useTranslations } from "next-intl";
import type { CampaignKind } from "@yourtal/contracts/campaign";
import type { AdFormat } from "@yourtal/contracts/campaign/ad-format";
import { reportFormatOf } from "@yourtal/contracts/campaign/ad-format";
import { Badge } from "@yourtal/ui/badge";

export interface CampaignFormatBadgeProps {
  adFormat: AdFormat;
  kind: CampaignKind;
}

/** Names the format in words (Video, Short, Image, Audio), so it never rests on colour or an icon alone. */
export function CampaignFormatBadge({ adFormat, kind }: CampaignFormatBadgeProps) {
  const t = useTranslations("studio");
  return (
    <Badge variant="outline">
      {t(`campaignBuilder.format.badge.${reportFormatOf(adFormat, kind)}`)}
    </Badge>
  );
}
