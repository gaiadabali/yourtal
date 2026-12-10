"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@yourtal/ui/button";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Notice } from "@yourtal/ui/notice";
import { counterTradeAction } from "../wallet-plus-actions";
import type { TradeItemOption } from "./trade-items";

const REFUSALS = ["not_open", "item_not_tradeable", "item_already_offered", "item_in_handover"];

/** The recipient of a swap picks one of their own prizes, instant gifts or freebies to put up. */
export function TradeSwapPicker({
  offerId,
  itemTitle,
  choices,
  onChanged,
}: {
  offerId: string;
  itemTitle: string;
  choices: readonly TradeItemOption[];
  onChanged: () => void;
}) {
  const t = useTranslations("walletExtras.trades");
  const common = useTranslations("walletExtras.common");
  const [pending, startTransition] = useTransition();
  const [holdingId, setHoldingId] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (choices.length === 0) {
    return <p className="text-body-sm text-fg-muted">{t("noSwapItems")}</p>;
  }

  function submit() {
    if (holdingId === "") return;
    setError(null);
    startTransition(async () => {
      const result = await counterTradeAction(offerId, holdingId);
      if (!result.ok) {
        setError(REFUSALS.includes(result.code) ? t(`refusal.${result.code}`) : common("failed"));
        return;
      }
      onChanged();
    });
  }

  return (
    <div className="flex flex-col gap-2">
      <NativeSelect
        label={t("chooseSwap")}
        value={holdingId}
        onChange={(event) => setHoldingId(event.target.value)}
      >
        <option value="">{t("chooseSwapPlaceholder")}</option>
        {choices.map((choice) => (
          <option key={choice.key} value={choice.id}>
            {t(`kind.${choice.kind}`)}: {choice.title}
          </option>
        ))}
      </NativeSelect>
      <Button
        className="w-fit"
        loading={pending}
        disabled={holdingId === ""}
        onClick={submit}
        aria-label={t("putUpLabel", { title: itemTitle })}
      >
        {t("putUp")}
      </Button>
      {error ? <Notice tone="danger">{error}</Notice> : null}
    </div>
  );
}
