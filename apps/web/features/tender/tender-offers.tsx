"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { MemberTender, TenderOffer } from "@yourtal/contracts/tender/tender";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { Heading } from "@yourtal/ui/heading";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import { formatMinor, formatWhen } from "@/features/offers/offers-format";
import { acceptOfferAction } from "./tender-actions";
import { TenderAwardVoucher } from "./tender-award-voucher";

export interface TenderOffersProps {
  tender: MemberTender;
}

/**
 * The offers on one tender, lowest price first, and the accept step. Accepting asks first (a
 * confirm step), then shows the voucher it became. No payment is taken, and the copy says so.
 */
export function TenderOffers({ tender: initial }: TenderOffersProps) {
  const t = useTranslations("tender");
  const locale = useLocale();
  const [tender, setTender] = useState<MemberTender>(initial);
  const [confirming, setConfirming] = useState<string | null>(null);
  const [errorKey, setErrorKey] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const canAccept = tender.state === "open";

  function accept(offer: TenderOffer) {
    setErrorKey(null);
    startTransition(() => {
      void acceptOfferAction(tender.tenderId, offer.bidId).then((result) => {
        if (result.ok) {
          setTender(result.value);
          setConfirming(null);
          return;
        }
        setErrorKey(t.has(`offers.errors.${result.code}`) ? result.code : "failed");
      });
    });
  }

  return (
    <div className="flex flex-col gap-6">
      {tender.award ? (
        <section aria-labelledby="tender-voucher-heading" className="flex flex-col gap-3">
          <Heading id="tender-voucher-heading" level={2} size="title">
            {t("voucher.heading")}
          </Heading>
          <TenderAwardVoucher award={tender.award} region={tender.region} />
        </section>
      ) : null}

      <section aria-labelledby="tender-offers-heading" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <Heading id="tender-offers-heading" level={2} size="title">
            {t("offers.heading")}
          </Heading>
          {tender.offers.length > 0 ? (
            <Text size="body-sm" tone="muted">
              {t("offers.lowestFirst")}
            </Text>
          ) : null}
        </div>
        {tender.offers.length === 0 ? (
          <Text tone="muted">{t("offers.none")}</Text>
        ) : (
          <ul className="flex flex-col gap-3">
            {tender.offers.map((offer) => {
              const price = formatMinor(offer.priceMinor, tender.currency, locale);
              return (
                <li
                  key={offer.bidId}
                  className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-4"
                  data-testid="tender-offer"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="text-body font-semibold text-fg">{offer.businessName}</span>
                    <span className="text-title font-semibold text-fg">{price}</span>
                  </div>
                  <Text size="body-sm">{offer.note || t("offers.noNote")}</Text>
                  <Text size="caption" tone="muted">
                    {t("offers.validUntil", {
                      date: formatWhen(offer.validUntil, locale, tender.region),
                    })}
                  </Text>
                  {offer.state === "won" ? (
                    <Badge className="self-start">{t("offers.accepted")}</Badge>
                  ) : null}
                  {canAccept && offer.state === "active" ? (
                    confirming === offer.bidId ? (
                      <Notice
                        tone="info"
                        role="group"
                        aria-label={t("offers.confirmTitle", {
                          business: offer.businessName,
                          price,
                        })}
                        title={t("offers.confirmTitle", { business: offer.businessName, price })}
                      >
                        <Text size="body-sm">{t("offers.confirmBody")}</Text>
                        <div className="flex flex-wrap gap-2 pt-1">
                          <Button type="button" onClick={() => accept(offer)} loading={pending}>
                            {pending ? t("offers.accepting") : t("offers.confirm")}
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            disabled={pending}
                            onClick={() => setConfirming(null)}
                          >
                            {t("offers.cancel")}
                          </Button>
                        </div>
                      </Notice>
                    ) : (
                      <Button
                        type="button"
                        variant="secondary"
                        className="self-start"
                        onClick={() => {
                          setErrorKey(null);
                          setConfirming(offer.bidId);
                        }}
                      >
                        {t("offers.accept")}
                      </Button>
                    )
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        {errorKey ? (
          <Text size="body-sm" tone="danger" role="alert">
            {t(`offers.errors.${errorKey}`)}
          </Text>
        ) : null}
      </section>
    </div>
  );
}
