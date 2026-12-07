import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { PrizeVaultList } from "@/features/wallet/more/prize-vault-list";
import { WalletMoreShell } from "@/features/wallet/more/wallet-more-shell";
import { getPrizeVault } from "@/features/wallet/wallet-plus-data";

/** The prize vault (docs/16 AA6): to claim, with the business, received. */
export default async function WalletPrizesPage() {
  const [t, vault] = await Promise.all([getTranslations("walletExtras"), getPrizeVault()]);
  return (
    <WalletMoreShell title={t("prizes.title")} intro={t("prizes.intro")}>
      {vault.ok ? (
        <PrizeVaultList prizes={vault.data.prizes} />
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
