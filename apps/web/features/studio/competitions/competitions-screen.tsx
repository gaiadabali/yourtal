import { useTranslations } from "next-intl";
import type { StudioCompetitionList } from "@yourtal/contracts/competition/competition";
import { EmptyState } from "@yourtal/ui/empty-state";
import { Heading } from "@yourtal/ui/heading";
import { Notice } from "@yourtal/ui/notice";
import { CompetitionCreateForm } from "./competition-create-form";
import { StudioCompetitionItem } from "./studio-competition-item";

export interface CompetitionsScreenProps {
  data: StudioCompetitionList;
  businessId: string;
  /** Jurisdictions the create form offers (already filtered to the business's region and permits). */
  jurisdictions: readonly string[];
  nowMs: number;
  canEdit: boolean;
}

/**
 * Studio → Competitions: whether this deployment and business may run them, the create form, and
 * the business's competitions with their entries (avatars only) and draws.
 */
export function CompetitionsScreen({
  data,
  businessId,
  jurisdictions,
  nowMs,
  canEdit,
}: CompetitionsScreenProps) {
  const t = useTranslations("competitions");
  const studio = useTranslations("studio.competitions");
  const { availability, competitions } = data;
  const canCreate = canEdit && availability.mode !== null && jurisdictions.length > 0;

  return (
    <div className="flex flex-col gap-8">
      {availability.mode === null ? (
        <Notice tone="warning">{t("studio.notPermitted")}</Notice>
      ) : availability.mode === "staging_simulation" ? (
        <Notice tone="info">{studio("simulationBadge")}</Notice>
      ) : (
        <Notice tone="success">
          {availability.permittedJurisdictions.length > 0
            ? t("studio.permitted", { places: availability.permittedJurisdictions.join(", ") })
            : t("studio.permittedNone")}
        </Notice>
      )}

      {canCreate ? (
        <CompetitionCreateForm
          businessId={businessId}
          jurisdictions={jurisdictions}
          handoversAvailable={availability.handoversAvailable}
        />
      ) : null}

      <section aria-labelledby="studio-competitions-list" className="flex flex-col gap-3">
        <Heading id="studio-competitions-list" level={2} size="title">
          {t("studio.list.heading")}
        </Heading>
        {competitions.length === 0 ? (
          <EmptyState
            title={t("studio.empty.title")}
            description={t("studio.empty.body")}
            headingLevel={3}
          />
        ) : (
          <ul className="flex flex-col gap-4">
            {competitions.map((competition) => (
              <li key={competition.competitionId}>
                <StudioCompetitionItem
                  competition={competition}
                  businessId={businessId}
                  nowMs={nowMs}
                  canEdit={canEdit}
                  messagesAvailable={availability.messagesAvailable}
                />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
