"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  BusinessCompetitionEntry,
  StudioCompetition,
} from "@yourtal/contracts/competition/competition";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@yourtal/ui/card";
import { Text } from "@yourtal/ui/text";
import { formatWhen, shortHash } from "@/features/offers/offers-format";
import { AvatarMessageButton } from "@/features/studio/avatar-message/avatar-message-button";
import { drawCompetitionAction, listCompetitionEntriesAction } from "./competitions-actions";
import { CompetitionDrawRecord } from "./competition-draw-record";
import { CompetitionEntries } from "./competition-entries";

export interface StudioCompetitionItemProps {
  competition: StudioCompetition;
  businessId: string;
  /** The server's clock for this render, so "closed yet?" is the same on both sides. */
  nowMs: number;
  /** False for a role that may view but not run competitions (an analyst). */
  canEdit: boolean;
  /** The list's `availability.messagesAvailable`: "Message avatar" is hidden while it is off. */
  messagesAvailable?: boolean;
}

const STATE_VARIANT = { open: "success", drawn: "secondary", cancelled: "outline" } as const;

/**
 * One competition as its business sees it: window, entry count, the entries as avatars on request,
 * and a Draw button that unlocks only once it has closed. After the draw it shows the record.
 */
export function StudioCompetitionItem({
  competition: initial,
  businessId,
  nowMs,
  canEdit,
  messagesAvailable = false,
}: StudioCompetitionItemProps) {
  const t = useTranslations("competitions");
  const studio = useTranslations("studio.competitions");
  const locale = useLocale();
  const [competition, setCompetition] = useState<StudioCompetition>(initial);
  const [entries, setEntries] = useState<readonly BusinessCompetitionEntry[] | null>(null);
  const [showEntries, setShowEntries] = useState(false);
  const [entriesFailed, setEntriesFailed] = useState(false);
  const [drawError, setDrawError] = useState<string | null>(null);
  const [loading, startLoading] = useTransition();
  const [drawing, startDrawing] = useTransition();
  const { region } = competition;
  const closed = nowMs >= Date.parse(competition.closesAt);
  const drawable = competition.state === "open" && closed && canEdit;

  function toggleEntries() {
    const next = !showEntries;
    setShowEntries(next);
    if (!next || entries !== null) return;
    setEntriesFailed(false);
    startLoading(() => {
      void listCompetitionEntriesAction(businessId, competition.competitionId).then((result) => {
        if (result.ok) setEntries(result.value);
        else setEntriesFailed(true);
      });
    });
  }

  function draw() {
    setDrawError(null);
    startDrawing(() => {
      void drawCompetitionAction(businessId, competition.competitionId).then((result) => {
        if (result.ok) {
          setCompetition(result.value);
          setEntries(null);
          return;
        }
        setDrawError(t.has(`studio.draw.errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <Card data-testid="studio-competition">
      <CardHeader>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <CardTitle as="h3">{competition.title}</CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATE_VARIANT[competition.state]}>
              {t(`status.${competition.state}`)}
            </Badge>
            {competition.mode === "staging_simulation" ? (
              <Badge variant="warning">{studio("simulationBadge")}</Badge>
            ) : null}
          </div>
        </div>
        <Text size="body-sm" tone="muted">
          {t("studio.list.prize", { prize: competition.prizeTitle })}
        </Text>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <Text size="body-sm">
          {t("studio.list.window", {
            opens: formatWhen(competition.opensAt, locale, region),
            closes: formatWhen(competition.closesAt, locale, region),
          })}
        </Text>
        <Text size="body-sm">
          {t("studio.list.entries", { count: competition.entryCount })} · {t("fairness.commitment")}
          :{" "}
          <code className="font-mono" title={competition.seedCommitment}>
            {shortHash(competition.seedCommitment)}
          </code>
        </Text>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            aria-expanded={showEntries}
            onClick={toggleEntries}
          >
            {showEntries ? t("studio.list.hideEntries") : t("studio.list.viewEntries")}
          </Button>
          {competition.state === "open" && canEdit ? (
            <Button
              type="button"
              size="sm"
              disabled={!drawable}
              loading={drawing}
              onClick={draw}
              aria-describedby={drawable ? undefined : `${competition.competitionId}-draw-hint`}
            >
              {drawing ? t("studio.draw.drawing") : t("studio.draw.cta")}
            </Button>
          ) : null}
        </div>
        {competition.state === "open" && canEdit && !closed ? (
          <Text id={`${competition.competitionId}-draw-hint`} size="caption" tone="muted">
            {t("studio.draw.waitUntilClose")}
          </Text>
        ) : null}
        {drawError ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t(`studio.draw.errors.${drawError}`)}
          </Text>
        ) : null}

        {showEntries ? (
          loading ? (
            <Text size="body-sm" tone="muted">
              {t("studio.entries.loading")}
            </Text>
          ) : entriesFailed ? (
            <Text size="body-sm" tone="danger" role="alert">
              {t("studio.entries.failed")}
            </Text>
          ) : entries ? (
            <CompetitionEntries
              title={competition.title}
              entries={entries}
              businessId={businessId}
              canMessage={messagesAvailable && canEdit}
            />
          ) : null
        ) : null}

        {competition.draw ? (
          <section aria-label={t("studio.draw.recordHeading")} className="flex flex-col gap-3">
            <Text className="font-semibold">{t("studio.draw.recordHeading")}</Text>
            <Text size="body-sm" data-testid="draw-winner">
              {competition.winner
                ? t("studio.list.winner", { name: competition.winner.avatarName })
                : t("studio.list.noWinner")}
            </Text>
            {competition.winner ? (
              <AvatarMessageButton
                available={messagesAvailable && canEdit}
                businessId={businessId}
                target={{ entryId: competition.winner.entryId }}
                avatarName={competition.winner.avatarName}
              />
            ) : null}
            <CompetitionDrawRecord draw={competition.draw} region={region} />
          </section>
        ) : null}
      </CardContent>
    </Card>
  );
}
