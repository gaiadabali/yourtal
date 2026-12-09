import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { OutletsPanel } from "@/features/wallet/more/outlets-panel";
import { WalletMoreShell } from "@/features/wallet/more/wallet-more-shell";
import {
  getWalletCash,
  listOutletSpends,
  listPartnerOutlets,
} from "@/features/wallet/wallet-plus-data";

/** Partner outlets (docs/16 AA4): spend cash there, the business adds the uplift. Needs cash. */
export default async function WalletOutletsPage() {
  const [t, cash, outlets, spends] = await Promise.all([
    getTranslations("walletExtras"),
    getWalletCash(),
    listPartnerOutlets(),
    listOutletSpends(),
  ]);
  if (!cash.ok && cash.error.kind === "http" && cash.error.code === "cash_sim_disabled") {
    notFound();
  }
  return (
    <WalletMoreShell title={t("outlets.title")} intro={t("outlets.intro")}>
      {cash.ok && outlets.ok ? (
        <OutletsPanel
          outlets={outlets.data.outlets}
          spends={spends.ok ? spends.data.spends : []}
          simulated={outlets.data.simulated}
          cash={{ currency: cash.data.currency, availableMinor: cash.data.availableMinor }}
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
