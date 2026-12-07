import { notFound } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { ErrorState } from "@yourtal/ui/error-state";
import { CashPanel } from "@/features/wallet/more/cash-panel";
import { WalletMoreShell } from "@/features/wallet/more/wallet-more-shell";
import { getWalletCash } from "@/features/wallet/wallet-plus-data";

/** Top up and cash out (docs/16 AA3). Only exists while the API offers cash. */
export default async function WalletCashPage(props: PageProps<"/wallet/cash">) {
  const params = await props.searchParams;
  const requested = Array.isArray(params["do"]) ? params["do"][0] : params["do"];
  const [t, result] = await Promise.all([getTranslations("walletExtras"), getWalletCash()]);
  if (!result.ok && result.error.kind === "http" && result.error.code === "cash_sim_disabled") {
    notFound();
  }
  return (
    <WalletMoreShell title={t("cash.title")} intro={t("cash.intro")}>
      {result.ok ? (
        <CashPanel
          detail={result.data}
          initialDirection={requested === "cash_out" ? "cash_out" : "top_up"}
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
