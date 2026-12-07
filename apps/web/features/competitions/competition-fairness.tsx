import { useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import { KeyValue } from "@yourtal/ui/key-value";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { shortHash } from "@/features/offers/offers-format";

/**
 * The seed commitment (short, monospace) and, once drawn, the revealed seed. The commitment was
 * fixed before entries opened, so anyone can check the draw against it afterwards.
 */
export function CompetitionFairness({ competition }: { competition: MemberCompetition }) {
  const t = useTranslations("competitions");
  const { draw } = competition;
  return (
    <Section title={t("fairness.heading")} level={2}>
      <KeyValue
        layout="stacked"
        items={[
          {
            key: "commitment",
            label: t("fairness.commitment"),
            value: (
              <code
                className="break-all font-mono text-body-sm text-fg"
                title={competition.seedCommitment}
                data-testid="seed-commitment"
              >
                {shortHash(competition.seedCommitment)}
              </code>
            ),
          },
          ...(draw
            ? [
                {
                  key: "seed",
                  label: t("result.revealedSeed"),
                  value: (
                    <code
                      className="break-all font-mono text-body-sm text-fg"
                      title={draw.seed}
                      data-testid="revealed-seed"
                    >
                      {shortHash(draw.seed)}
                    </code>
                  ),
                },
              ]
            : []),
        ]}
      />
      <Text size="caption" tone="muted">
        {t("fairness.explainer")}
      </Text>
    </Section>
  );
}
