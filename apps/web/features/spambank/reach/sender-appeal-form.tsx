"use client";

import { useState } from "react";
import type { SyntheticEvent } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Notice } from "@yourtal/ui/notice";
import { Textarea } from "@yourtal/ui/textarea";
import { fileAppealAction } from "./sender-pay-actions";
import type { AppealOutcome } from "./sender-pay-data";

export const APPEAL_REASON_MIN = 20;
export const APPEAL_REASON_MAX = 2000;

/** Looks like an address: the API checks properly, this only saves a round trip. */
export const looksLikeEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

const FAILURE: Partial<Record<AppealOutcome, string>> = {
  not_blocked: "appealNotBlocked",
  rate_limited: "appealRateLimited",
  invalid_request: "appealInvalid",
  invalid_link: "appealInvalid",
};

/** Asks GOD staff to review a block. Says nothing about which members voted. */
export function SenderAppealForm({
  domain,
  sig,
}: {
  readonly domain: string;
  readonly sig: string;
}) {
  const t = useTranslations("spambank.senderPay");
  const [email, setEmail] = useState("");
  const [reason, setReason] = useState("");
  const [touched, setTouched] = useState(false);
  const [pending, setPending] = useState(false);
  const [outcome, setOutcome] = useState<AppealOutcome | null>(null);

  const trimmed = reason.trim();
  const emailBad = touched && !looksLikeEmail(email.trim());
  const reasonBad = touched && trimmed.length < APPEAL_REASON_MIN;

  async function submit(e: SyntheticEvent) {
    e.preventDefault();
    setTouched(true);
    if (!looksLikeEmail(email.trim()) || trimmed.length < APPEAL_REASON_MIN) return;
    setPending(true);
    const result = await fileAppealAction(domain, sig, email.trim(), trimmed).catch(
      (): AppealOutcome => "unavailable",
    );
    setPending(false);
    setOutcome(result);
  }

  if (outcome === "filed") return <Notice tone="success">{t("appealFiled")}</Notice>;

  return (
    <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4" noValidate>
      {outcome !== null ? (
        <Notice tone="danger">{t(FAILURE[outcome] ?? "appealFailed")}</Notice>
      ) : null}
      <Input
        label={t("appealEmail")}
        type="email"
        autoComplete="email"
        maxLength={254}
        value={email}
        onChange={(e) => setEmail(e.target.value)}
        {...(emailBad ? { errorMessage: t("appealEmailInvalid") } : {})}
      />
      <Textarea
        label={t("appealReason")}
        helpText={t("appealReasonHelp", { min: APPEAL_REASON_MIN })}
        maxLength={APPEAL_REASON_MAX}
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        {...(reasonBad ? { errorMessage: t("appealReasonShort", { min: APPEAL_REASON_MIN }) } : {})}
      />
      <Button type="submit" className="self-start" loading={pending}>
        {t("appealSubmit")}
      </Button>
    </form>
  );
}
