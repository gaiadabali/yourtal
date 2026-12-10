"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type {
  AvatarMessageChannel,
  AvatarMessageSent,
  AvatarMessageTarget,
} from "@yourtal/contracts/avatar/avatar-inbox";
import { Button } from "@yourtal/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@yourtal/ui/dialog";
import { Input } from "@yourtal/ui/input";
import { Notice } from "@yourtal/ui/notice";
import { SegmentedControl } from "@yourtal/ui/segmented-control";
import { Textarea } from "@yourtal/ui/textarea";
import { DemoBadge } from "@/features/shell/demo-badge";
import { sendAvatarMessageAction } from "./avatar-message-actions";
import {
  BODY_MAX,
  CHANNELS,
  ERROR_CODES,
  SUBJECT_MAX,
  TERMINAL_CODES,
  type ErrorCode,
} from "./avatar-message-limits";

export interface AvatarMessageDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  businessId: string;
  target: AvatarMessageTarget;
  avatarName: string;
}

/**
 * The one dialog behind every "Message avatar" button. It is a transactional note about an entry,
 * a prize or a handover, never marketing, and it only ever names the avatar: there is no address
 * to show because the business is never given one.
 */
export function AvatarMessageDialog({
  open,
  onOpenChange,
  businessId,
  target,
  avatarName,
}: AvatarMessageDialogProps) {
  const t = useTranslations("studioAvatarMessage");
  const [channel, setChannel] = useState<AvatarMessageChannel>("email");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sent, setSent] = useState<AvatarMessageSent | null>(null);
  const [error, setError] = useState<ErrorCode | null>(null);
  const [pending, startTransition] = useTransition();

  const ready = subject.trim().length > 0 && body.trim().length > 0;
  // Trying again cannot work for these: the day's limit, or "not on", or a vanished target.
  const blocked = error !== null && TERMINAL_CODES.includes(error);

  function change(next: boolean) {
    if (!next) {
      setChannel("email");
      setSubject("");
      setBody("");
      setSent(null);
      setError(null);
    }
    onOpenChange(next);
  }

  function send() {
    setError(null);
    startTransition(async () => {
      const result = await sendAvatarMessageAction(businessId, {
        target,
        channel,
        subject: subject.trim(),
        body: body.trim(),
      });
      if (result.ok) return setSent(result.value);
      setError(ERROR_CODES.find((code) => code === result.code) ?? "failed");
    });
  }

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent closeLabel={t("close")}>
        <DialogHeader>
          <DialogTitle>{t("title")}</DialogTitle>
          <DialogDescription>{t("description", { name: avatarName })}</DialogDescription>
        </DialogHeader>
        {sent ? (
          <div className="mt-4 flex flex-col gap-3">
            <Notice tone="success" title={t("sent.title")}>
              <p>{t("sent.body", { name: avatarName })}</p>
            </Notice>
            {sent.demo ? <DemoNote /> : null}
            <DialogFooter>
              <Button type="button" onClick={() => change(false)}>
                {t("done")}
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <form
            className="mt-4 flex flex-col gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              if (ready && !pending && !blocked) send();
            }}
          >
            <p className="text-body-sm text-fg-muted">{t("note")}</p>
            <SegmentedControl
              label={t("channelLabel")}
              options={CHANNELS.map((value) => ({ value, label: t(`channel.${value}`) }))}
              value={channel}
              onChange={(next) => {
                setChannel(next);
                // "Can't receive this" is about the channel, so picking another clears it.
                if (error === "avatar_unreachable") setError(null);
              }}
            />
            <Input
              label={t("subjectLabel")}
              value={subject}
              maxLength={SUBJECT_MAX}
              onChange={(event) => setSubject(event.target.value)}
            />
            <Textarea
              label={t("bodyLabel")}
              value={body}
              rows={5}
              maxLength={BODY_MAX}
              helpText={t("counter", { count: body.length, max: BODY_MAX })}
              onChange={(event) => setBody(event.target.value)}
            />
            {error ? <Notice tone="danger">{t(`error.${error}`)}</Notice> : null}
            <DialogFooter>
              <Button type="button" variant="secondary" onClick={() => change(false)}>
                {t("cancel")}
              </Button>
              <Button type="submit" loading={pending} disabled={!ready || blocked}>
                {t("send")}
              </Button>
            </DialogFooter>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function DemoNote() {
  const t = useTranslations("studioAvatarMessage");
  return (
    <div className="flex flex-col items-start gap-1">
      <DemoBadge />
      <p className="text-caption text-fg-muted">{t("demo")}</p>
    </div>
  );
}
