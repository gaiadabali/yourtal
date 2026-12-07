"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { ConsentedSource, MyProfile } from "@yourtal/contracts/profile/api";
import { OCCUPATION_CODES } from "@yourtal/contracts/profile/levels";
import type { OccupationCode } from "@yourtal/contracts/profile/levels";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Notice } from "@yourtal/ui/notice";
import { Section } from "@yourtal/ui/section";
import { Switch } from "@yourtal/ui/switch";
import { Text } from "@yourtal/ui/text";
import type { ApiResult } from "@/lib/api/api-fetch";
import { MeLevelsSteps } from "./me-levels-steps";
import { useMeActionStatus } from "./use-me-action-status";

export interface MeLevelsActions {
  setOccupation: (occupation: OccupationCode | null) => Promise<ApiResult<MyProfile>>;
  setSource: (source: ConsentedSource, enabled: boolean) => Promise<ApiResult<MyProfile>>;
}

export interface MeLevelsSectionProps {
  initialProfile: MyProfile;
  actions: MeLevelsActions;
}

const SOURCES: readonly { source: ConsentedSource; kind: "occupation" | "spend" | "inbox" }[] = [
  { source: "occupation", kind: "occupation" },
  { source: "spending", kind: "spend" },
  { source: "inbox", kind: "inbox" },
];

const KNOWN_ERRORS = new Set(["god_consent_required", "teen_not_profiled"]);

/**
 * "Your profile": the member's level (1 to 4), what each level earns, and one switch per source
 * of deeper profile data. Every source is off until turned on, and turning it off deletes what is
 * held from it (the server does that). A teen is never profiled: the section is a note, no
 * controls. Until the GOD notice is accepted the switches are off limits and say why.
 */
export function MeLevelsSection({ initialProfile, actions }: MeLevelsSectionProps) {
  const t = useTranslations("profileLevels");
  const [profile, setProfile] = useState(initialProfile);
  const { status, isPending, run } = useMeActionStatus();

  if (!profile.eligible) {
    return (
      <Section title={t("levels.heading")}>
        <Notice tone="info" title={t("levels.teen.title")}>
          <Text size="body-sm">{t("levels.teen.body")}</Text>
        </Notice>
      </Section>
    );
  }

  const apply = (next: MyProfile) => setProfile(next);
  const sourceOf = (source: ConsentedSource) => profile.sources.find((s) => s.source === source);
  const occupation = sourceOf("occupation");
  const occupationValue = occupation?.enabled ? (occupation.codes[0] ?? "") : "";

  return (
    <Section title={t("levels.heading")} description={t("levels.intro")} id="me-levels">
      <MeLevelsSteps profile={profile} />

      {profile.inGod ? null : (
        <Notice
          tone="warning"
          title={t("levels.godRequired.title")}
          action={
            <a className="text-body-sm font-semibold underline" href="#me-god-group">
              {t("levels.godRequired.cta")}
            </a>
          }
        >
          <Text size="body-sm">{t("levels.godRequired.body")}</Text>
        </Notice>
      )}

      <Section
        level={3}
        title={t("levels.sources.heading")}
        description={t("levels.sources.intro")}
      >
        {SOURCES.map(({ source, kind }) => {
          const entry = sourceOf(source);
          const enabled = entry?.enabled === true;
          const held = entry?.codes ?? [];
          return (
            <div
              key={source}
              className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4"
            >
              <div className="flex items-start justify-between gap-4">
                <div className="flex flex-col gap-1">
                  <Text size="label">{t(`levels.source.${source}.title`)}</Text>
                  <Text size="body-sm" tone="muted">
                    {t(`levels.source.${source}.body`)}
                  </Text>
                  <Text size="body-sm" tone="muted">
                    {t("levels.source.offNote")}
                  </Text>
                </div>
                <Switch
                  label={t(`levels.source.${source}.switch`)}
                  hideLabel
                  checked={enabled}
                  disabled={isPending || (!profile.inGod && !enabled)}
                  onCheckedChange={(next) => run(() => actions.setSource(source, next), apply)}
                />
              </div>

              {source === "occupation" ? (
                <NativeSelect
                  label={t("levels.occupation.label")}
                  helpText={
                    enabled ? t("levels.occupation.help") : t("levels.occupation.turnOnFirst")
                  }
                  value={occupationValue}
                  disabled={!enabled || isPending}
                  onChange={(event) => {
                    const value = event.target.value;
                    run(
                      () => actions.setOccupation(value === "" ? null : (value as OccupationCode)),
                      apply,
                    );
                  }}
                >
                  <option value="">{t("levels.occupation.none")}</option>
                  {OCCUPATION_CODES.map((code) => (
                    <option key={code} value={code}>
                      {t(`codes.occupation.${code}`)}
                    </option>
                  ))}
                </NativeSelect>
              ) : enabled ? (
                <Text size="body-sm" tone="muted">
                  {held.length === 0
                    ? t("levels.source.waiting")
                    : t("levels.source.held", {
                        list: held.map((code) => t(`codes.${kind}.${code}`)).join(", "),
                      })}
                </Text>
              ) : null}
            </div>
          );
        })}
      </Section>

      {status.kind === "success" ? (
        <Text size="body-sm" tone="muted" role="status">
          {t("levels.saved")}
        </Text>
      ) : null}
      {status.kind === "error" ? (
        <Text size="body-sm" tone="danger" role="alert">
          {KNOWN_ERRORS.has(status.code)
            ? t(`levels.error.${status.code}`)
            : t("levels.error.generic")}
        </Text>
      ) : null}
    </Section>
  );
}
