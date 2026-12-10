"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useFormatter, useTranslations } from "next-intl";
import type { Avatar, AvatarContact } from "@yourtal/contracts/avatar/avatar";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import { Section } from "@yourtal/ui/section";
import { Text } from "@yourtal/ui/text";
import { DemoBadge } from "@/features/shell/demo-badge";
import { regenerateAvatarNameAction } from "./avatar-actions";

export interface AvatarCardProps {
  initialAvatar: Avatar;
  /** Set only where the API says the avatar inbox is available (`GET /api/me/avatar/inbox`). */
  inbox?: { unread: number } | null;
}

type Problem = { readonly kind: "limit"; readonly resetsAt: string } | { readonly kind: "failed" };

/**
 * Me → Your avatar: the name, email, phone and P.O. Box businesses see instead of the member's
 * own. The name can only be swapped for another generated one, never typed.
 */
export function AvatarCard({ initialAvatar, inbox = null }: AvatarCardProps) {
  const t = useTranslations("avatar");
  const demo = useTranslations("demo");
  const format = useFormatter();
  const [avatar, setAvatar] = useState<Avatar>(initialAvatar);
  const [problem, setProblem] = useState<Problem | null>(null);
  const [isPending, startTransition] = useTransition();

  function handleNewName() {
    setProblem(null);
    startTransition(() => {
      void regenerateAvatarNameAction().then((result) => {
        if (result.ok) {
          setAvatar(result.data);
          return;
        }
        const resetsAt = result.error.kind === "http" ? result.error.details?.["resetsAt"] : null;
        setProblem(
          result.error.kind === "http" &&
            result.error.code === "avatar_regeneration_limit" &&
            typeof resetsAt === "string"
            ? { kind: "limit", resetsAt }
            : { kind: "failed" },
        );
      });
    });
  }

  const time = (iso: string) => format.dateTime(new Date(iso), { timeStyle: "short" });

  function contactValue(contact: AvatarContact, notIssued: React.ReactNode) {
    if (contact.state === "not_allowed") {
      return (
        <Text as="span" tone="muted">
          {t("contactNotAllowed")}
        </Text>
      );
    }
    if (contact.state === "not_issued") return notIssued;
    return (
      <span className="inline-flex flex-wrap items-center gap-2">
        <span className="break-all">{contact.value}</span>
        {contact.simulated ? <DemoBadge /> : null}
      </span>
    );
  }

  const notIssued = (
    <Text as="span" tone="muted">
      {t("notIssued")}
    </Text>
  );
  const emailNotIssued = (
    <span className="flex flex-col gap-1">
      <Text as="span" tone="muted">
        {t("emailNotIssued")}
      </Text>
      <Link href="/mail" className="underline">
        {t("openMailCta")}
      </Link>
    </span>
  );
  const anySimulated = [avatar.phone, avatar.poBox].some(
    (contact) => contact.state === "issued" && contact.simulated,
  );
  const { remaining, resetsAt } = avatar.regenerations;

  return (
    <Section title={t("heading")} description={t("intro")}>
      <div className="flex flex-col gap-4">
        <KeyValue
          layout="stacked"
          items={[
            {
              key: "name",
              label: t("nameLabel"),
              value: (
                <span className="text-title font-medium" data-testid="avatar-name">
                  {avatar.name}
                </span>
              ),
            },
            {
              key: "email",
              label: t("emailLabel"),
              value: contactValue(avatar.email, emailNotIssued),
            },
            { key: "phone", label: t("phoneLabel"), value: contactValue(avatar.phone, notIssued) },
            { key: "poBox", label: t("poBoxLabel"), value: contactValue(avatar.poBox, notIssued) },
          ]}
        />
        {anySimulated ? (
          <Text size="caption" tone="muted">
            {demo("contacts")}
          </Text>
        ) : null}
        {inbox ? (
          <Link
            href="/me/avatar-inbox"
            className="inline-flex min-h-11 w-fit items-center gap-2 font-semibold text-accent-text underline"
          >
            {t("inboxCta")}
            {inbox.unread > 0 ? (
              <span className="text-caption font-normal text-fg-muted">
                {t("inboxUnread", { count: inbox.unread })}
              </span>
            ) : null}
          </Link>
        ) : null}
        <Text size="body-sm" tone="muted">
          {t("nameHint")}
        </Text>
        <div className="flex flex-col gap-1">
          <Button
            type="button"
            variant="secondary"
            className="self-start"
            onClick={handleNewName}
            disabled={isPending || remaining === 0}
          >
            {t("newNameCta")}
          </Button>
          <Text size="caption" tone="muted">
            {t("remaining", { count: remaining })}
            {remaining === 0 && resetsAt !== null
              ? ` ${t("resetsAt", { time: time(resetsAt) })}`
              : ""}
          </Text>
        </div>
        {problem?.kind === "limit" ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t("limitReached", { time: time(problem.resetsAt) })}
          </Text>
        ) : null}
        {problem?.kind === "failed" ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t("failed")}
          </Text>
        ) : null}
      </div>
    </Section>
  );
}
