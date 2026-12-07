"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { OpenTender } from "@yourtal/contracts/tender/tender";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Textarea } from "@yourtal/ui/textarea";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen, regionOfCurrency } from "@/features/offers/offers-format";
import { formText } from "@/features/offers/offers-form";
import { parseTypedAmount } from "@/features/offers/offers-amount";
import { placeTenderBidAction } from "./studio-tenders-actions";

export interface TenderBidPanelProps {
  tender: OpenTender;
  businessId: string;
  /** False for a role that may view but not bid (an analyst). */
  canEdit: boolean;
}

/** This business's own offer on a tender, and the form to make one while it is open. */
export function TenderBidPanel({ tender: initial, businessId, canEdit }: TenderBidPanelProps) {
  const t = useTranslations("tender.studio");
  const locale = useLocale();
  const [tender, setTender] = useState<OpenTender>(initial);
  const [invalid, setInvalid] = useState(false);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, startTransition] = useTransition();
  const region = regionOfCurrency(tender.currency);
  const { myBid } = tender;

  function submit(event: React.SyntheticEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const price = parseTypedAmount(formText(data, "price"), tender.currency);
    const days = Number(formText(data, "validDays"));
    const note = formText(data, "note").trim();
    setErrorKey(null);
    if (price === null || !Number.isInteger(days) || days < 1 || days > 90 || note.length > 280) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    startTransition(() => {
      void placeTenderBidAction(businessId, tender.tenderId, {
        priceMinor: price,
        note,
        validDays: days,
      }).then((result) => {
        if (result.ok) {
          setTender(result.value);
          setSent(true);
          return;
        }
        setErrorKey(t.has(`bid.errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      {myBid ? (
        <div className="flex flex-col gap-1" data-testid="my-offer">
          <Text className="font-semibold">
            {t("myOffer", { price: formatMinor(myBid.priceMinor, tender.currency, locale) })}{" "}
            <Badge variant="secondary">{t(`myOfferState.${myBid.state}`)}</Badge>
          </Text>
          {myBid.note ? <Text size="body-sm">{myBid.note}</Text> : null}
          <Text size="caption" tone="muted">
            {t("validUntil", { date: formatWhen(myBid.validUntil, locale, region) })} ·{" "}
            {t("commission", {
              amount: formatMinor(myBid.commissionMinor, tender.currency, locale),
            })}
          </Text>
        </div>
      ) : (
        <Text size="body-sm" tone="muted">
          {t("noOffer")}
        </Text>
      )}
      {sent ? (
        <Text size="body-sm" tone="success" role="status">
          {t("bid.sent")}
        </Text>
      ) : null}
      {tender.open && !myBid && canEdit ? (
        <form
          onSubmit={submit}
          noValidate
          aria-label={`${t("bid.heading")}: ${tender.title}`}
          className="flex flex-col gap-3 border-t border-border-subtle pt-3"
        >
          <Input
            name="price"
            label={t("bid.price", { currency: tender.currency })}
            helpText={t("bid.priceHelp")}
            inputMode="decimal"
            required
          />
          <Textarea
            name="note"
            label={t("bid.note")}
            helpText={t("bid.noteHelp")}
            rows={2}
            maxLength={280}
          />
          <Input
            name="validDays"
            type="number"
            label={t("bid.validDays")}
            min={1}
            max={90}
            step={1}
            defaultValue={14}
          />
          <Button type="submit" size="sm" className="self-start" loading={pending}>
            {pending ? t("bid.sending") : t("bid.submit")}
          </Button>
          {invalid ? (
            <Text size="body-sm" tone="danger" role="alert">
              {t("bid.invalid")}
            </Text>
          ) : null}
          {errorKey ? (
            <Text size="body-sm" tone="danger" role="alert">
              {t(`bid.errors.${errorKey}`)}
            </Text>
          ) : null}
        </form>
      ) : null}
    </div>
  );
}
