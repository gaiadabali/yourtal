"use client";

import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { Currency } from "@yourtal/contracts/money/currency";
import { TradeOfferCard, type TradeOfferWithAudit } from "./trade-offer-card";
import { TradeOfferForm } from "./trade-offer-form";
import type { TradeItemOption } from "./trade-items";

export interface TradesPanelProps {
  items: readonly TradeItemOption[];
  offers: readonly TradeOfferWithAudit[];
  cashCurrency: Currency | null;
  /** From `GET /api/wallet/trades`: whether swaps are on. */
  swapEnabled?: boolean;
}

/** Trades: offer something, then the offers sent and received with their replies and audit trail. */
export function TradesPanel({
  items,
  offers,
  cashCurrency,
  swapEnabled = false,
}: TradesPanelProps) {
  const t = useTranslations("walletExtras.trades");
  const router = useRouter();
  const refresh = () => router.refresh();
  // What the member could put up against a swap: their own prizes, instant gifts and freebies.
  const swapChoices = items.filter((item) => item.kind !== "voucher");
  const newestFirst = [...offers].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const groups = [
    {
      id: "trades-received",
      heading: t("received"),
      empty: t("noReceived"),
      rows: newestFirst.filter((o) => o.direction === "received"),
    },
    {
      id: "trades-sent",
      heading: t("sent"),
      empty: t("noSent"),
      rows: newestFirst.filter((o) => o.direction === "sent"),
    },
  ];
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="trades-offer" className="flex flex-col gap-3">
        <h2 id="trades-offer" className="font-display text-title font-bold text-fg">
          {t("offerHeading")}
        </h2>
        <TradeOfferForm
          items={items}
          cashCurrency={cashCurrency}
          swapEnabled={swapEnabled}
          onSent={refresh}
        />
      </section>
      {groups.map((group) => (
        <section key={group.id} aria-labelledby={group.id} className="flex flex-col gap-3">
          <h2 id={group.id} className="font-display text-title font-bold text-fg">
            {group.heading}
          </h2>
          {group.rows.length === 0 ? (
            <p className="text-body-sm font-sans text-fg-muted">{group.empty}</p>
          ) : (
            <ul className="flex flex-col gap-3">
              {group.rows.map((offer) => (
                <TradeOfferCard
                  key={offer.offerId}
                  offer={offer}
                  swapChoices={swapChoices}
                  onChanged={refresh}
                />
              ))}
            </ul>
          )}
        </section>
      ))}
    </div>
  );
}
