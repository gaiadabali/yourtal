"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import type { AudienceEstimate } from "@yourtal/contracts/profile/api";
import { OCCUPATION_CODES, SPEND_CATEGORY_CODES } from "@yourtal/contracts/profile/levels";
import { Chip } from "@yourtal/ui/chip";
import type { ApiResult } from "@/lib/api/api-fetch";
import type { AudienceQuery } from "./campaign-channel-actions";

export interface CampaignEditorProfileTargetingProps {
  occupations: string[];
  spendCategories: string[];
  districts: string[];
  onChange: (patch: { targetOccupations?: string[]; targetSpendCategories?: string[] }) => void;
  disabled?: boolean;
  /** Left out where there is no API to ask (the demo data source): the picks work, the estimate is not shown. */
  fetchEstimate?: (query: AudienceQuery) => Promise<ApiResult<AudienceEstimate>>;
}

type Estimate =
  { kind: "loading" } | { kind: "ready"; estimate: AudienceEstimate } | { kind: "error" };

const DEBOUNCE_MS = 300;

/** Picks, in the canonical order of the closed list, with `code` toggled. */
function toggled(all: readonly string[], current: readonly string[], code: string): string[] {
  const next = new Set(current);
  if (next.has(code)) next.delete(code);
  else next.add(code);
  return all.filter((item) => next.has(item));
}

/**
 * "Hand-pick from deeper profiles": occupation and spending groups, with a live estimate of how
 * many members that reaches. A business picks groups and never sees who is in them; a group
 * under the server's floor is described as "fewer than {floor}", the small number itself is
 * never shown (the server does not send it).
 */
export function CampaignEditorProfileTargeting({
  occupations,
  spendCategories,
  districts,
  onChange,
  disabled,
  fetchEstimate,
}: CampaignEditorProfileTargetingProps) {
  const t = useTranslations("profileLevels");
  const [estimate, setEstimate] = useState<Estimate>({ kind: "loading" });
  const latest = useRef(0);
  const key = JSON.stringify([occupations, spendCategories, districts]);

  useEffect(() => {
    if (fetchEstimate === undefined) return;
    const ticket = ++latest.current;
    setEstimate({ kind: "loading" });
    const timer = setTimeout(() => {
      void fetchEstimate({ occupations, spend: spendCategories, districts }).then((result) => {
        if (ticket !== latest.current) return;
        setEstimate(result.ok ? { kind: "ready", estimate: result.data } : { kind: "error" });
      });
    }, DEBOUNCE_MS);
    return () => clearTimeout(timer);
    // `key` stands for the three lists; `fetchEstimate` is stable for the editor's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetchEstimate]);

  return (
    <section aria-labelledby="profile-targeting-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h3 id="profile-targeting-heading" className="text-label font-sans text-fg">
          {t("studio.heading")}
        </h3>
        <p className="text-xs font-sans text-fg-muted">{t("studio.intro")}</p>
      </div>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-label font-sans text-fg">{t("studio.occupationsLegend")}</legend>
        <div className="flex flex-wrap gap-2">
          {OCCUPATION_CODES.map((code) => (
            <Chip
              key={code}
              pressed={occupations.includes(code)}
              disabled={disabled === true}
              onPressedChange={() =>
                onChange({ targetOccupations: toggled(OCCUPATION_CODES, occupations, code) })
              }
            >
              {t(`codes.occupation.${code}`)}
            </Chip>
          ))}
        </div>
      </fieldset>

      <fieldset className="flex flex-col gap-2">
        <legend className="text-label font-sans text-fg">{t("studio.spendLegend")}</legend>
        <div className="flex flex-wrap gap-2">
          {SPEND_CATEGORY_CODES.map((code) => (
            <Chip
              key={code}
              pressed={spendCategories.includes(code)}
              disabled={disabled === true}
              onPressedChange={() =>
                onChange({
                  targetSpendCategories: toggled(SPEND_CATEGORY_CODES, spendCategories, code),
                })
              }
            >
              {t(`codes.spend.${code}`)}
            </Chip>
          ))}
        </div>
      </fieldset>

      {fetchEstimate === undefined ? null : (
        <div
          role="status"
          aria-live="polite"
          data-testid="audience-estimate"
          className="rounded-card border border-border-subtle bg-surface-sunken p-3 text-body-sm font-sans text-fg"
        >
          <span className="font-semibold">{t("studio.estimate.label")}: </span>
          {estimate.kind === "loading"
            ? t("studio.estimate.loading")
            : estimate.kind === "error"
              ? t("studio.estimate.unavailable")
              : estimate.estimate.belowFloor || estimate.estimate.reach === null
                ? t("studio.estimate.belowFloor", { floor: estimate.estimate.floor })
                : t("studio.estimate.reach", { count: estimate.estimate.reach })}
        </div>
      )}
    </section>
  );
}
