import { useTranslations } from "next-intl";
import { Badge } from "@yourtal/ui/badge";
import { Text } from "@yourtal/ui/text";

/** The demo lines that can sit under the badge (the `demo` catalogue). */
export type DemoCaption =
  | "cash"
  | "cashOut"
  | "bankDetails"
  | "outlets"
  | "tradeSale"
  | "loyalty"
  | "contacts"
  | "draw"
  | "parcel";

export interface DemoBadgeViewProps {
  label: string;
  /** The plain line under the badge; left out where the layout has no room. */
  caption?: string | undefined;
}

/** The one "Demo" mark, already translated: for callers with no next-intl provider (the player). */
export function DemoBadgeView({ label, caption }: DemoBadgeViewProps) {
  if (!caption) return <Badge variant="secondary">{label}</Badge>;
  return (
    <div className="flex flex-col items-start gap-1">
      <Badge variant="secondary">{label}</Badge>
      <Text size="caption" tone="muted">
        {caption}
      </Text>
    </div>
  );
}

/** A small "Demo" badge with an optional muted line, shown wherever a marker says the money or vendor is a demo. */
export function DemoBadge({ caption }: { caption?: DemoCaption }) {
  const t = useTranslations("demo");
  return <DemoBadgeView label={t("badge")} caption={caption ? t(caption) : undefined} />;
}
