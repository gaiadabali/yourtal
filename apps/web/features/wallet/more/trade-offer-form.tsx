"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { Currency } from "@yourtal/contracts/money/currency";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { NativeSelect } from "@yourtal/ui/native-select";
import { Notice } from "@yourtal/ui/notice";
import { SegmentedControl } from "@yourtal/ui/segmented-control";
import { DemoBadge } from "@/features/shell/demo-badge";
import { TermsAcceptSheet } from "../terms-accept-sheet";
import { createTradeOfferAction } from "../wallet-plus-actions";
import { formatMinor, parseMajorToMinor } from "../wallet-money";
import type { TradeItemOption } from "./trade-items";

export interface TradeOfferFormProps {
  items: readonly TradeItemOption[];
  /** Null while cash is off: then an offer can only be a transfer. */
  cashCurrency: Currency | null;
  onSent: () => void;
}

type Mode = "transfer" | "sell";

/** Offer one item to another member by avatar name, free or for a cash price. */
export function TradeOfferForm({ items, cashCurrency, onSent }: TradeOfferFormProps) {
  const t = useTranslations("walletExtras.trades");
  const common = useTranslations("walletExtras.common");
  const locale = useLocale();
  const [pending, startTransition] = useTransition();
  const [itemKey, setItemKey] = useState("");
  const [avatar, setAvatar] = useState("");
  const [mode, setMode] = useState<Mode>("transfer");
  const [price, setPrice] = useState("");
  const [error, setError] = useState<{ field: "price" | "form"; text: string } | null>(null);
  const [sent, setSent] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const termsT = useTranslations("walletExtras.terms");

  if (items.length === 0) {
    return <p className="text-body-sm font-sans text-fg-muted">{t("noItems")}</p>;
  }

  function submit(event: React.SyntheticEvent) {
    event.preventDefault();
    setSent(null);
    const item = items.find((i) => i.key === itemKey);
    if (!item || avatar.trim() === "") return setError({ field: "form", text: common("failed") });
    let priceMinor: number | null = null;
    if (mode === "sell" && cashCurrency) {
      priceMinor = parseMajorToMinor(price, cashCurrency);
      if (priceMinor === null) {
        return setError({
          field: "price",
          text: t("invalidPrice", { example: formatMinor(500, cashCurrency, locale) }),
        });
      }
    }
    setError(null);
    startTransition(async () => {
      const result = await createTradeOfferAction({
        itemKind: item.kind,
        itemId: item.id,
        recipientAvatarName: avatar.trim(),
        priceMinor,
      });
      if (!result.ok) {
        const known = [
          "recipient_not_found",
          "trade_to_self",
          "item_not_tradeable",
          "item_already_offered",
          "price_needs_cash",
          "insufficient_cash",
          "not_open",
          "terms_not_accepted",
        ];
        if (result.code === "terms_not_accepted") setTermsOpen(true);
        setError({
          field: "form",
          text: known.includes(result.code) ? t(`refusal.${result.code}`) : common("failed"),
        });
        return;
      }
      setSent(t("sentOk", { avatar: result.value.counterpartAvatar }));
      setItemKey("");
      setAvatar("");
      setPrice("");
      onSent();
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
      <NativeSelect
        label={t("itemLabel")}
        value={itemKey}
        onChange={(event) => setItemKey(event.target.value)}
      >
        <option value="">{t("itemPlaceholder")}</option>
        {items.map((item) => (
          <option key={item.key} value={item.key}>
            {t(`kind.${item.kind}`)}: {item.title}
          </option>
        ))}
      </NativeSelect>
      <Input
        label={t("recipientLabel")}
        helpText={t("recipientHelp")}
        autoComplete="off"
        value={avatar}
        onChange={(event) => setAvatar(event.target.value)}
      />
      {cashCurrency ? (
        <>
          <SegmentedControl<Mode>
            label={t("modeLabel")}
            value={mode}
            onChange={setMode}
            options={[
              { value: "transfer", label: t("modeTransfer") },
              { value: "sell", label: t("modeSell") },
            ]}
          />
          {mode === "sell" ? (
            <Input
              label={t("priceLabel", { currency: cashCurrency })}
              inputMode="decimal"
              autoComplete="off"
              value={price}
              onChange={(event) => setPrice(event.target.value)}
              {...(error?.field === "price" ? { errorMessage: error.text } : {})}
            />
          ) : null}
          {mode === "sell" && price.trim() !== "" ? <DemoBadge caption="tradeSale" /> : null}
        </>
      ) : null}
      {error?.field === "form" ? <Notice tone="danger">{error.text}</Notice> : null}
      {sent ? <Notice tone="success">{sent}</Notice> : null}
      <Button type="submit" className="w-fit" loading={pending}>
        {t("send")}
      </Button>
      <TermsAcceptSheet
        feature="trading"
        open={termsOpen}
        onOpenChange={setTermsOpen}
        onAccepted={() => {
          setTermsOpen(false);
          setError(null);
          setSent(termsT("accepted"));
        }}
      />
    </form>
  );
}
