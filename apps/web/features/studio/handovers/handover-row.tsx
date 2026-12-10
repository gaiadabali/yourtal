"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useFormatter, useTranslations } from "next-intl";
import type { StudioHandover } from "@yourtal/contracts/reward/holding-handover";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import { Notice } from "@yourtal/ui/notice";
import { AvatarMessageButton } from "@/features/studio/avatar-message/avatar-message-button";
import { markHandoverSentAction } from "./handovers-actions";

export interface HandoverRowProps {
  handover: StudioHandover;
  businessId: string;
  /** Marking a handover sent is an edit: a role that may only look sees no button. */
  canEdit: boolean;
  /** The list's `messagesAvailable`: "Message avatar" is hidden while it is off. */
  messagesAvailable?: boolean;
}

const ERROR_KEYS = ["feature_off", "not_found"] as const;

/**
 * One claim. The business sees the avatar's name and the email or P.O. Box exactly as the API
 * gave them, and nothing else about the member. A demo P.O. Box arrives as null with
 * `addressIsDemo`, so there is no address here to send anything to.
 */
export function HandoverRow({
  handover,
  businessId,
  canEdit,
  messagesAvailable = false,
}: HandoverRowProps) {
  const t = useTranslations("studioHandovers");
  const format = useFormatter();
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [marked, setMarked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium" });
  const { avatar } = handover;
  const demoPost = handover.method === "post" && handover.addressIsDemo;

  const details = [
    { key: "avatar", label: t("avatarLabel"), value: avatar.avatarName },
    ...(handover.method === "email" && avatar.avatarEmail
      ? [{ key: "email", label: t("emailLabel"), value: avatar.avatarEmail }]
      : []),
    ...(handover.method === "post" && !demoPost && avatar.avatarPoBox
      ? [{ key: "poBox", label: t("poBoxLabel"), value: avatar.avatarPoBox }]
      : []),
  ];

  function markSent() {
    setError(null);
    startTransition(async () => {
      const result = await markHandoverSentAction(businessId, handover.holdingId);
      if (!result.ok) {
        const known = ERROR_KEYS.find((code) => code === result.code);
        return setError(known ?? "failed");
      }
      setMarked(true);
      router.refresh();
    });
  }

  return (
    <li
      data-testid="studio-handover"
      className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-title font-sans font-semibold text-fg">
          {handover.itemTitle}
          {handover.quantity > 1 ? ` ${t("quantity", { count: handover.quantity })}` : ""}
        </h2>
        <Badge variant="secondary">{t(`kind.${handover.itemKind}`)}</Badge>
      </div>
      <p className="text-body-sm text-fg-muted">
        {t(`source.${handover.source}`)} · {t(`method.${handover.method}`)}
      </p>
      <KeyValue layout="inline" items={details} />
      {demoPost ? <p className="text-body-sm text-fg-muted">{t("demoAddress")}</p> : null}
      <p className="text-body-sm text-fg-muted">
        {[
          t("requestedAt", { date: date(handover.requestedAt) }),
          handover.sentAt ? t("sentAt", { date: date(handover.sentAt) }) : null,
          handover.receivedAt ? t("receivedAt", { date: date(handover.receivedAt) }) : null,
        ]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {handover.state === "requested" && canEdit ? (
        marked ? (
          <p role="status" className="text-body-sm font-semibold text-fg">
            {t("marked")}
          </p>
        ) : (
          <Button
            className="w-fit"
            loading={pending}
            aria-label={t("markSentFor", { title: handover.itemTitle })}
            onClick={markSent}
          >
            {t("markSent")}
          </Button>
        )
      ) : null}
      <AvatarMessageButton
        available={messagesAvailable && canEdit}
        businessId={businessId}
        target={{ claimId: handover.holdingId }}
        avatarName={avatar.avatarName}
      />
      {error ? <Notice tone="danger">{t(`error.${error}`)}</Notice> : null}
    </li>
  );
}
