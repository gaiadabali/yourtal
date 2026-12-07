"use client";

import { useTranslations } from "next-intl";
import type { MyProfile } from "@yourtal/contracts/profile/api";
import { Badge } from "@yourtal/ui/badge";
import { Progress } from "@yourtal/ui/progress";
import { Text } from "@yourtal/ui/text";

/** 1000 basis points is +10%; 250 is +2.5%. */
export function percentOf(bps: number): number {
  return bps / 100;
}

type StepState = "done" | "next" | "later";

/** Level 1 is done when interests or an area are declared; each higher level when the member has reached it. */
function stepStates(profile: MyProfile): Record<1 | 2 | 3 | 4, StepState> {
  const done = {
    1: profile.hasInterestsOrDistrict,
    2: profile.level >= 2,
    3: profile.level >= 3,
    4: profile.level >= 4,
  } as const;
  const next = ([1, 2, 3, 4] as const).find((n) => !done[n]);
  const state = (n: 1 | 2 | 3 | 4): StepState => (done[n] ? "done" : n === next ? "next" : "later");
  return { 1: state(1), 2: state(2), 3: state(3), 4: state(4) };
}

/** The level, a bar out of four, and what each level is and earns. Uplift is shown as extra points, never money. */
export function MeLevelsSteps({ profile }: { profile: MyProfile }) {
  const t = useTranslations("profileLevels.levels");
  const states = stepStates(profile);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <Text size="label">{t("currentLevel", { level: profile.level })}</Text>
        <Progress value={profile.level} max={4} aria-label={t("progressLabel")} />
        <Text size="body-sm" tone="muted">
          {profile.upliftBps > 0
            ? t("currentUplift", { percent: percentOf(profile.upliftBps) })
            : t("noUplift")}
        </Text>
      </div>
      <ol aria-label={t("stepsLabel")} className="flex flex-col gap-2">
        {([1, 2, 3, 4] as const).map((n) => {
          const uplift = n === 1 ? 0 : profile.levelUpliftBps[String(n) as "2" | "3" | "4"];
          return (
            <li
              key={n}
              className="flex flex-col gap-1 rounded-card border border-border-subtle bg-surface p-3"
            >
              <div className="flex flex-wrap items-center gap-2">
                <Text size="label" as="span">
                  {n}. {t(`step.${n}.title`)}
                </Text>
                <Badge variant={states[n] === "done" ? "secondary" : "outline"}>
                  {t(
                    states[n] === "done"
                      ? "stepDone"
                      : states[n] === "next"
                        ? "stepNext"
                        : "stepLater",
                  )}
                </Badge>
                {uplift > 0 ? (
                  <Badge variant="outline">
                    {t("upliftBadge", { percent: percentOf(uplift) })}
                  </Badge>
                ) : null}
              </div>
              <Text size="body-sm" tone="muted">
                {t(`step.${n}.body`)}
              </Text>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
