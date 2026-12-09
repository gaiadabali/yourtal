"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import {
  BASKET_LINE_KINDS,
  type BasketLineKind,
} from "@yourtal/contracts/reward/reward-instrument";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import type { OpenCompetitionOption } from "./campaign-basket-actions";
import type { BasketLineDraft } from "./campaign-basket-form";

export interface CampaignBasketLineFieldsProps {
  line: BasketLineDraft;
  index: number;
  disabled?: boolean;
  errorMessage?: string | undefined;
  /** The business's open competitions, for a competition-entry line. */
  competitions?: readonly OpenCompetitionOption[];
  onChange: (line: BasketLineDraft) => void;
  onRemove: () => void;
}

function isLineKind(value: string): value is BasketLineKind {
  return (BASKET_LINE_KINDS as readonly string[]).includes(value);
}

/** One non-cash line of the reward basket (docs/16 X). */
export function CampaignBasketLineFields({
  line,
  index,
  disabled,
  errorMessage,
  competitions = [],
  onChange,
  onRemove,
}: CampaignBasketLineFieldsProps) {
  const t = useTranslations("studio");
  const kindId = useId();
  const competitionFieldId = useId();
  const set = (patch: Partial<BasketLineDraft>) => onChange({ ...line, ...patch });

  return (
    <fieldset className="flex flex-col gap-3 rounded-md border border-border-subtle p-3">
      <legend className="px-1 text-label font-sans font-semibold text-fg">
        {t("campaignBuilder.basket.lineLegend", { number: index + 1 })}
      </legend>
      <NativeSelect
        label={t("campaignBuilder.basket.kindLabel")}
        id={kindId}
        value={line.kind}
        disabled={disabled}
        onChange={(event) => {
          const kind = event.target.value;
          if (isLineKind(kind)) set({ kind });
        }}
      >
        {BASKET_LINE_KINDS.map((kind) => (
          <option key={kind} value={kind}>
            {t(`campaignBuilder.basket.kind.${kind}`)}
          </option>
        ))}
      </NativeSelect>
      <Input
        label={t("campaignBuilder.basket.titleLabel")}
        value={line.title}
        maxLength={80}
        disabled={disabled}
        onChange={(event) => set({ title: event.target.value })}
        {...(errorMessage === undefined ? {} : { errorMessage })}
      />
      {line.kind === "voucher" ? (
        <Input
          label={t("campaignBuilder.basket.listingLabel")}
          value={line.listingId}
          disabled={disabled}
          onChange={(event) => set({ listingId: event.target.value })}
        />
      ) : null}
      {line.kind === "competition_entry" ? (
        <div className="flex flex-col gap-1">
          <NativeSelect
            label={t("campaignBuilder.basket.competitionLabel")}
            id={competitionFieldId}
            value={line.competitionId}
            disabled={disabled}
            onChange={(event) => set({ competitionId: event.target.value })}
          >
            <option value="">{t("campaignBuilder.basket.competitionPlaceholder")}</option>
            {competitions.map((competition) => (
              <option key={competition.competitionId} value={competition.competitionId}>
                {competition.title}
              </option>
            ))}
            {line.competitionId !== "" &&
            !competitions.some((c) => c.competitionId === line.competitionId) ? (
              <option value={line.competitionId}>
                {t("campaignBuilder.basket.competitionSaved")}
              </option>
            ) : null}
          </NativeSelect>
          <p className="text-xs font-sans text-fg-muted">
            {competitions.length === 0
              ? t("campaignBuilder.basket.competitionNone")
              : t("campaignBuilder.basket.competitionHint")}
          </p>
        </div>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <Input
          label={t("campaignBuilder.basket.unitsLabel")}
          type="number"
          min={1}
          value={line.kind === "competition_entry" ? "1" : line.unitsPerViewer}
          disabled={disabled || line.kind === "competition_entry"}
          onChange={(event) => set({ unitsPerViewer: event.target.value })}
        />
        <Input
          label={t("campaignBuilder.basket.thresholdLabel")}
          type="number"
          min={0}
          max={10}
          value={line.thresholdCorrect}
          disabled={disabled}
          onChange={(event) => set({ thresholdCorrect: event.target.value })}
        />
        <Input
          label={t("campaignBuilder.basket.maxUnitsLabel")}
          type="number"
          min={1}
          value={line.maxUnits}
          disabled={disabled}
          onChange={(event) => set({ maxUnits: event.target.value })}
        />
        <Input
          label={t("campaignBuilder.basket.validDaysLabel")}
          type="number"
          min={1}
          max={365}
          value={line.validDays}
          disabled={disabled}
          onChange={(event) => set({ validDays: event.target.value })}
        />
      </div>
      <div className="flex items-center justify-between gap-3">
        <span className="text-xs font-sans text-fg-muted">
          {line.issuedUnits > 0
            ? t("campaignBuilder.basket.issued", { count: line.issuedUnits })
            : ""}
        </span>
        <Button type="button" size="sm" variant="ghost" disabled={disabled} onClick={onRemove}>
          {t("campaignBuilder.basket.removeLine")}
        </Button>
      </div>
    </fieldset>
  );
}
