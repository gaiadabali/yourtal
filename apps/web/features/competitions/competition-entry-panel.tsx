"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { AvatarContact } from "@yourtal/contracts/avatar/avatar";
import type { CompetitionEntryForm } from "@yourtal/contracts/competition/competition-entry";
import type { Region } from "@yourtal/contracts/region";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import { Notice } from "@yourtal/ui/notice";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { formatWhen } from "@/features/offers/offers-format";
import { enterCompetitionAction } from "./competition-actions";

export interface CompetitionEntryPanelProps {
  form: CompetitionEntryForm;
  region: Region;
  /** Set when the member is already in: the panel shows the receipt instead of the button. */
  enteredAt?: string | null;
}

/**
 * The entry form, filled from the avatar. The member types nothing: one tap enters. Name and email
 * are real; phone and P.O. Box show a small "Demo" label while the provider is simulated.
 */
export function CompetitionEntryPanel({
  form,
  region,
  enteredAt = null,
}: CompetitionEntryPanelProps) {
  const t = useTranslations("competitions.entry");
  const locale = useLocale();
  const [done, setDone] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function enter() {
    setErrorKey(null);
    startTransition(() => {
      void enterCompetitionAction(form.competitionId).then((result) => {
        if (result.ok) {
          setDone(true);
          return;
        }
        setErrorKey(t.has(`errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  function slot(contact: AvatarContact) {
    if (contact.state === "not_allowed") {
      return (
        <Text as="span" tone="muted">
          {t("notAllowed")}
        </Text>
      );
    }
    if (contact.state === "not_issued") {
      return (
        <Text as="span" tone="muted">
          {t("notIssued")}
        </Text>
      );
    }
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="break-all">{contact.value}</span>
        {contact.simulated ? <Badge variant="secondary">{t("demo")}</Badge> : null}
      </span>
    );
  }

  const anySimulated = [form.email, form.phone, form.poBox].some(
    (c) => c.state === "issued" && c.simulated,
  );
  const receipt = done
    ? t("done")
    : enteredAt !== null
      ? t("enteredAt", { date: formatWhen(enteredAt, locale, region) })
      : null;

  return (
    <Section title={t("heading")} description={t("intro")} level={2}>
      <KeyValue
        layout="stacked"
        items={[
          {
            key: "name",
            label: t("avatarName"),
            value: (
              <span className="text-title font-medium" data-testid="entry-avatar-name">
                {form.avatarName}
              </span>
            ),
          },
          { key: "email", label: t("email"), value: slot(form.email) },
          { key: "phone", label: t("phone"), value: slot(form.phone) },
          { key: "poBox", label: t("poBox"), value: slot(form.poBox) },
        ]}
      />
      {anySimulated ? (
        <Text size="caption" tone="muted">
          {t("demoNote")}
        </Text>
      ) : null}
      <Text size="body-sm" data-testid="contact-via">
        {form.contactVia === "avatar_email"
          ? t("contactViaAvatarEmail")
          : t("contactViaAvatarContacts")}
      </Text>
      {receipt !== null ? (
        <Notice tone="success" role="status">
          {receipt}
        </Notice>
      ) : form.canEnter ? (
        <div className="flex flex-col gap-2">
          <Button type="button" className="self-start" onClick={enter} loading={pending}>
            {pending ? t("entering") : t("cta")}
          </Button>
          {errorKey ? (
            <Text size="body-sm" tone="danger" role="alert">
              {t(`errors.${errorKey}`)}
            </Text>
          ) : null}
        </div>
      ) : form.blockedReason ? (
        <Notice tone="info">{t(`blocked.${form.blockedReason}`)}</Notice>
      ) : null}
    </Section>
  );
}
