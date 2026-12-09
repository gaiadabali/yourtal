"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { TradeAuditEvent, TradeOfferView } from "@yourtal/contracts/reward/trade";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import { DemoBadge } from "@/features/shell/demo-badge";
import { respondToTradeAction, type TradeResponse } from "../wallet-plus-actions";
import { formatShortDate, type SupportedLocale } from "../wallet-format";
import { formatMinor } from "../wallet-money";

export type TradeOfferWithAudit = TradeOfferView & { audit: TradeAuditEvent[] };

const REFUSALS = ["not_open", "insufficient_cash", "item_not_tradeable"];

/** One offer: what it is, who it is with (avatar name only), the audit trail, and the replies still open to the member. */
export function TradeOfferCard({
  offer,
  onChanged,
}: {
  offer: TradeOfferWithAudit;
  onChanged: () => void;
}) {
  const t = useTranslations("walletExtras.trades");
  const common = useTranslations("walletExtras.common");
  const locale = useLocale() as SupportedLocale;
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const open = offer.state === "offered";

  function respond(response: TradeResponse) {
    setError(null);
    startTransition(async () => {
      const result = await respondToTradeAction(offer.offerId, response);
      if (!result.ok) {
        setError(REFUSALS.includes(result.code) ? t(`refusal.${result.code}`) : common("failed"));
        return;
      }
      onChanged();
    });
  }

  return (
    <li className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4 font-sans">
      <div className="flex items-baseline justify-between gap-3">
        <div className="flex flex-col">
          <h3 className="text-body font-semibold text-fg">{offer.itemTitle}</h3>
          <p className="text-body-sm text-fg-muted">
            {t(`kind.${offer.itemKind}`)} ·{" "}
            {offer.direction === "sent"
              ? t("to", { avatar: offer.counterpartAvatar })
              : t("from", { avatar: offer.counterpartAvatar })}
          </p>
        </div>
        <span className="text-body-sm font-semibold text-fg">{t(`state.${offer.state}`)}</span>
      </div>
      <p className="text-body-sm text-fg">
        {offer.price
          ? t("forPrice", {
              price: formatMinor(offer.price.amountMinor, offer.price.currency, locale),
            })
          : t("free")}
        {open ? (
          <span className="text-fg-muted">
            {" "}
            · {t("expires", { date: formatShortDate(offer.expiresAt, locale) })}
          </span>
        ) : null}
      </p>
      {offer.simulated ? <DemoBadge caption="tradeSale" /> : null}
      {open ? (
        <div className="flex flex-wrap gap-2">
          {offer.direction === "received" ? (
            <>
              <Button
                loading={pending}
                onClick={() => respond("accept")}
                aria-label={t("acceptLabel", { title: offer.itemTitle })}
              >
                {t("accept")}
              </Button>
              <Button
                variant="ghost"
                disabled={pending}
                onClick={() => respond("decline")}
                aria-label={t("declineLabel", { title: offer.itemTitle })}
              >
                {t("decline")}
              </Button>
            </>
          ) : (
            <Button
              variant="secondary"
              loading={pending}
              onClick={() => respond("cancel")}
              aria-label={t("cancelLabel", { title: offer.itemTitle })}
            >
              {t("cancel")}
            </Button>
          )}
        </div>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      <details className="text-body-sm">
        <summary className="w-fit cursor-pointer font-semibold text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
          {t("trail")}
        </summary>
        <ol className="mt-2 flex flex-col gap-1 text-fg-muted">
          {offer.audit.map((entry, index) => (
            <li key={`${entry.event}-${String(index)}`}>
              {t("trailLine", {
                event: t(`event.${entry.event}`),
                actor: entry.actor,
                date: formatShortDate(entry.at, locale),
              })}
            </li>
          ))}
        </ol>
      </details>
    </li>
  );
}
