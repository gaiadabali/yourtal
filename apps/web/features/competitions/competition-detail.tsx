import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import type { MemberCompetition } from "@yourtal/contracts/competition/competition";
import type { CompetitionEntryForm } from "@yourtal/contracts/competition/competition-entry";
import { Heading } from "@yourtal/ui/heading";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { formatWhen } from "@/features/offers/offers-format";
import { CompetitionBadges } from "./competition-badges";
import { CompetitionEntryPanel } from "./competition-entry-panel";
import { CompetitionFairness } from "./competition-fairness";
import { competitionPhase } from "./competition-phase";
import { CompetitionResult } from "./competition-result";

export interface CompetitionDetailProps {
  competition: MemberCompetition;
  /** Null when the form could not be read: the page still shows everything else. */
  entryForm: CompetitionEntryForm | null;
  nowMs: number;
}

/** One competition: the prize, when it runs, the entry (one tap), the fairness check, the terms. */
export function CompetitionDetail({ competition, entryForm, nowMs }: CompetitionDetailProps) {
  const t = useTranslations("competitions");
  const locale = useLocale();
  const phase = competitionPhase(competition, nowMs);
  const showEntry = entryForm !== null && (phase === "open" || competition.entered);

  return (
    <div className="flex flex-col gap-8">
      <header className="flex flex-col gap-3">
        <Link href="/competitions" className="text-label text-accent-text hover:underline">
          {t("back")}
        </Link>
        <Heading level={1} size="headline">
          {competition.prizeTitle}
        </Heading>
        <Text tone="muted">
          {competition.title} · {t("by", { business: competition.businessName })}
        </Text>
        <CompetitionBadges competition={competition} nowMs={nowMs} />
        <Text size="body-sm">
          {t("opens", { date: formatWhen(competition.opensAt, locale, competition.region) })} ·{" "}
          {t("closes", { date: formatWhen(competition.closesAt, locale, competition.region) })}
        </Text>
      </header>

      {competition.prizeDescription ? (
        <Section title={t("prize")} level={2}>
          <Text>{competition.prizeDescription}</Text>
        </Section>
      ) : null}

      <CompetitionResult competition={competition} />

      {showEntry ? (
        <CompetitionEntryPanel
          form={entryForm}
          region={competition.region}
          enteredAt={competition.enteredAt}
        />
      ) : null}

      <CompetitionFairness competition={competition} />

      <Section title={t("terms")} level={2}>
        <Text size="body-sm" className="whitespace-pre-line">
          {competition.terms}
        </Text>
      </Section>
    </div>
  );
}
