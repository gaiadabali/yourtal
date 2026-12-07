"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { CODE_LENGTH, isWellFormedCode, normaliseCode } from "@yourtal/contracts/participation";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import type { RedeemOutcome } from "./redeem-actions";

export interface RedeemFormProps {
  redeem: (code: string, idempotencyKey: string) => Promise<RedeemOutcome>;
}

/** What is typed, shown as XXXXX-XXXXX: the dash appears by itself and a pasted code is tidied. */
export function formatTypedCode(input: string): string {
  const clean = normaliseCode(input).slice(0, CODE_LENGTH);
  return clean.length > 5 ? `${clean.slice(0, 5)}-${clean.slice(5)}` : clean;
}

type Result = Extract<RedeemOutcome, { ok: true }>["result"];

/**
 * A member's way in for an off-line channel: type the code from the ad, the letter, the text or
 * the event. A refusal is worded here by its code; a good code names the channel and leads to the
 * end quiz on the campaign's own watch page (which does not read a session from the address, so
 * the link is the campaign).
 */
export function RedeemForm({ redeem }: RedeemFormProps) {
  const t = useTranslations("participation");
  const [value, setValue] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [done, setDone] = useState<Result | null>(null);

  async function submit(event: React.SyntheticEvent) {
    event.preventDefault();
    if (pending) return;
    if (!isWellFormedCode(value)) {
      setError(t("redeem.error.malformed"));
      return;
    }
    setError(null);
    setPending(true);
    const outcome = await redeem(value, crypto.randomUUID());
    setPending(false);
    if (outcome.ok) setDone(outcome.result);
    else setError(t(`redeem.error.${outcome.reason}`));
  }

  if (done !== null) {
    return (
      <div className="flex flex-col gap-4">
        <Notice tone="success" title={t("redeem.success.title")}>
          <Text size="body-sm">
            {done.state === "completed"
              ? t("redeem.success.completed")
              : done.state === "voided"
                ? t("redeem.success.voided")
                : t("redeem.success.body", { channel: t(`channels.${done.channel}`) })}
          </Text>
        </Notice>
        <div className="flex flex-wrap gap-2">
          {done.state === "verified" ? (
            <Button asChild>
              <a href={`/watch/${done.campaignId}`}>{t("redeem.success.cta")}</a>
            </Button>
          ) : null}
          <Button
            variant="ghost"
            onClick={() => {
              setDone(null);
              setValue("");
            }}
          >
            {t("redeem.another")}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <form onSubmit={(event) => void submit(event)} noValidate className="flex flex-col gap-4">
      <Input
        label={t("redeem.codeLabel")}
        helpText={t("redeem.codeHelp")}
        value={value}
        onChange={(event) => {
          setValue(formatTypedCode(event.target.value));
          setError(null);
        }}
        {...(error === null ? {} : { errorMessage: error })}
        autoComplete="off"
        autoCapitalize="characters"
        autoCorrect="off"
        spellCheck={false}
        inputMode="text"
        maxLength={CODE_LENGTH + 1}
        className="font-mono uppercase tracking-widest"
      />
      <div>
        <Button type="submit" loading={pending}>
          {t("redeem.submit")}
        </Button>
      </div>
    </form>
  );
}
