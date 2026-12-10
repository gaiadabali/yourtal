"use client";

import { useState } from "react";
import { Mail, MessageSquare } from "lucide-react";
import { useFormatter, useTranslations } from "next-intl";
import type { AvatarInboxItem } from "@yourtal/contracts/avatar/avatar-inbox";
import { Button } from "@yourtal/ui/button";
import { cn } from "@yourtal/ui/cn";
import { Text } from "@yourtal/ui/text";
import { DemoBadge } from "@/features/shell/demo-badge";
import {
  discardInboxItemAction,
  forwardInboxItemAction,
  markInboxItemReadAction,
} from "./avatar-inbox-actions";

export interface InboxItemProps {
  item: AvatarInboxItem;
  onUpdate: (next: AvatarInboxItem) => void;
  onDiscarded: (id: string) => void;
}

type Answer = "demo" | "requested" | null;

/** One text or piece of post. Each action answers inline, so nothing moves under the thumb. */
export function InboxItem({ item, onUpdate, onDiscarded }: InboxItemProps) {
  const t = useTranslations("avatarInbox");
  const format = useFormatter();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [answer, setAnswer] = useState<Answer>(null);

  const unread = item.state === "unread";
  const Icon = item.channel === "text" ? MessageSquare : Mail;
  const titleId = `inbox-item-${item.id}`;
  const title = item.subject.trim() || t(`noSubject.${item.channel}`);

  async function run<T>(
    task: () => Promise<{ ok: true; value: T } | { ok: false; code: string }>,
    done: (value: T) => void,
  ) {
    setBusy(true);
    setFailed(false);
    const result = await task();
    setBusy(false);
    if (result.ok) done(result.value);
    else setFailed(true);
  }

  const markRead = () =>
    run(
      () => markInboxItemReadAction(item.id),
      (next) => onUpdate(next ?? { ...item, state: "read" }),
    );

  const discard = () =>
    run(
      () => discardInboxItemAction(item.id),
      () => onDiscarded(item.id),
    );

  const forward = () =>
    run(
      () => forwardInboxItemAction(item.id),
      (result) => {
        if (result.forwarded) {
          onUpdate(result.item);
          setAnswer("requested");
        } else if (result.reason === "demo_nothing_to_forward") {
          setAnswer("demo");
        } else {
          setFailed(true);
        }
      },
    );

  return (
    <article
      aria-labelledby={titleId}
      className={cn(
        "flex flex-col gap-3 rounded-card border bg-surface p-4",
        unread ? "border-accent-text" : "border-border-subtle",
      )}
    >
      <div className="flex flex-wrap items-center gap-2 text-caption font-sans text-fg-muted">
        <Icon aria-hidden="true" className="size-4 shrink-0" />
        <span>{t(`channel.${item.channel}`)}</span>
        <time dateTime={item.createdAt}>
          {format.dateTime(new Date(item.createdAt), { dateStyle: "medium", timeStyle: "short" })}
        </time>
        {unread ? (
          <span className="inline-flex items-center gap-1 font-medium text-accent-text">
            <span aria-hidden="true" className="size-2 rounded-full bg-accent-text" />
            {t("unread")}
          </span>
        ) : null}
        {item.simulated ? <DemoBadge /> : null}
      </div>

      <div className="flex flex-col gap-1">
        <h2
          id={titleId}
          className={cn("text-title font-sans text-fg", unread ? "font-semibold" : "font-medium")}
        >
          {title}
        </h2>
        <Text size="body-sm" tone="muted">
          {t("from", { sender: item.senderLabel })}
        </Text>
        <Text className="mt-1 whitespace-pre-line break-words">{item.body}</Text>
      </div>

      {confirming ? (
        <div role="group" aria-label={t("discard")} className="flex flex-col gap-2">
          <Text size="body-sm">{t("discardAsk")}</Text>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="danger"
              className="min-h-11"
              disabled={busy}
              onClick={() => void discard()}
            >
              {t("discardConfirm")}
            </Button>
            <Button
              variant="ghost"
              className="min-h-11"
              disabled={busy}
              onClick={() => setConfirming(false)}
            >
              {t("keep")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          {unread ? (
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={busy}
              onClick={() => void markRead()}
            >
              {t("markRead")}
            </Button>
          ) : null}
          {item.state !== "forward_requested" ? (
            <Button
              variant="secondary"
              className="min-h-11"
              disabled={busy}
              onClick={() => void forward()}
            >
              {t("forward")}
            </Button>
          ) : null}
          <Button
            variant="ghost"
            className="min-h-11"
            disabled={busy}
            onClick={() => setConfirming(true)}
          >
            {t("discard")}
          </Button>
        </div>
      )}

      {answer === "demo" ? (
        <Text size="body-sm" role="status">
          {t("forwardDemo")}
        </Text>
      ) : null}
      {answer === "requested" || (answer === null && item.state === "forward_requested") ? (
        <Text size="body-sm" role="status">
          {t("forwardRequested")}
        </Text>
      ) : null}
      {failed ? (
        <Text size="body-sm" tone="danger" role="alert">
          {t("actionFailed")}
        </Text>
      ) : null}
    </article>
  );
}
