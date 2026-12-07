import { useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { Notice } from "@yourtal/ui/notice";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";

/** Won, or not this time, and how many entries the draw was made from. */
export function CompetitionResult({ competition }: { competition: MemberCompetition }) {
  const t = useTranslations("competitions");
  const { draw } = competition;
  if (!draw) {
    return competition.state === "open" ? null : (
      <Section title={t("result.heading")} level={2}>
        <Text tone="muted">{t("result.waiting")}</Text>
      </Section>
    );
  }
  return (
    <Section title={t("result.heading")} level={2}>
      {competition.entered ? (
        <Notice tone={competition.won ? "success" : "info"} role="status">
          {competition.won ? t("result.won") : t("result.lost")}
        </Notice>
      ) : null}
      <Text size="body-sm" tone="muted">
        {t("result.drawnOf", { count: draw.entryCount })}
      </Text>
    </Section>
  );
}
