import { useLocale, useTranslations } from "next-intl";
import type { CompetitionDraw } from "@yourtal/contracts/competition/competition";
import type { Region } from "@yourtal/contracts/region";
import { KeyValue } from "@yourtal/ui/key-value";
import { formatWhen, shortHash } from "@/features/offers/offers-format";

/** The draw as recorded: anyone holding the entry list can recompute the winner from it. */
export function CompetitionDrawRecord({ draw, region }: { draw: CompetitionDraw; region: Region }) {
  const t = useTranslations("competitions.studio.draw");
  const locale = useLocale();
  const mono = (hex: string, testId?: string) => (
    <code
      className="break-all font-mono text-body-sm"
      title={hex}
      {...(testId ? { "data-testid": testId } : {})}
    >
      {shortHash(hex)}
    </code>
  );
  return (
    <KeyValue
      layout="stacked"
      items={[
        {
          key: "algorithm",
          label: t("algorithm"),
          value: <span className="break-words">{draw.algorithm}</span>,
        },
        { key: "seed", label: t("seed"), value: mono(draw.seed, "draw-seed") },
        { key: "digest", label: t("entriesDigest"), value: mono(draw.entriesDigest) },
        { key: "count", label: t("entryCount"), value: String(draw.entryCount) },
        { key: "at", label: t("drawnAt"), value: formatWhen(draw.drawnAt, locale, region) },
      ]}
    />
  );
}
