import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { tradeableItems } from "@/features/wallet/more/trade-items";
import { TradesPanel } from "@/features/wallet/more/trades-panel";
import { WalletMoreShell } from "@/features/wallet/more/wallet-more-shell";
import { getWalletHoldings } from "@/features/wallet/wallet-holdings-data";
import { listTradeOffers } from "@/features/wallet/wallet-plus-data";

/** Trades between members (docs/16 AA5), by avatar name. A price only shows while cash is on. */
export default async function WalletTradesPage() {
  const [t, offers, holdings] = await Promise.all([
    getTranslations("walletExtras"),
    listTradeOffers(),
    getWalletHoldings(),
  ]);
  return (
    <WalletMoreShell title={t("trades.title")} intro={t("trades.intro")}>
      {offers.ok && holdings.ok ? (
        <TradesPanel
          items={tradeableItems(holdings.data)}
          offers={offers.data.offers}
          cashCurrency={holdings.data.cash?.currency ?? null}
          swapEnabled={offers.data.swapEnabled}
        />
      ) : (
        <ErrorState
          headingLevel={2}
          title={t("common.loadFailedTitle")}
          description={t("common.loadFailedBody")}
        />
      )}
    </WalletMoreShell>
  );
}
