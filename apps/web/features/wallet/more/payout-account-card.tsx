"use client";

import { useState, useTransition } from "react";
import { useTranslations } from "next-intl";
import type { MemberPayoutAccountView } from "@yourtal/contracts/reward/wallet-cash";
import { Button } from "@yourtal/ui/button";
import { Notice } from "@yourtal/ui/notice";
import { navigateTo } from "@/features/connect/connect-navigate";
import { DemoBadge } from "@/features/shell/demo-badge";
import { startPayoutAccountLinkAction } from "../wallet-plus-actions";

/** The anchor the cash form points at when a cash-out is refused for want of bank details. */
export const PAYOUT_ACCOUNT_ANCHOR = "payout-account";

export interface PayoutAccountCardProps {
  /** Null when the API could not be asked just now (a provider or network failure). */
  view: MemberPayoutAccountView | null;
  /** The member has just come back from the processor's page (`?payouts=returned`). */
  returned?: boolean;
}

/** "•••3456": only the last four digits ever reach the page. */
export function maskedAccount(last4: string): string {
  return `•••${last4}`;
}

/** Where cash-outs are paid to (WP1-T7): add, finish or update the member's bank details at the processor. */
export function PayoutAccountCard({ view, returned = false }: PayoutAccountCardProps) {
  const t = useTranslations("walletExtras.cash.bank");
  const [pending, startTransition] = useTransition();
  const [failed, setFailed] = useState(false);

  function openBankDetails() {
    setFailed(false);
    startTransition(async () => {
      const result = await startPayoutAccountLinkAction();
      if (!result.ok) return setFailed(true);
      // The button stays busy while the browser leaves for the processor's page.
      navigateTo(result.value.url);
    });
  }

  const ready = view?.state === "ready";
  const account = view?.bankLast4 ? maskedAccount(view.bankLast4) : null;
  const buttonLabel = view?.state === "needs_details" ? t("finish") : t("add");

  return (
    <section
      id={PAYOUT_ACCOUNT_ANCHOR}
      aria-labelledby="payout-account-heading"
      className="flex scroll-mt-6 flex-col items-start gap-3 rounded-card border border-border-subtle bg-surface p-4"
    >
      <h2
        id="payout-account-heading"
        className="font-display text-title font-bold text-fg"
        tabIndex={-1}
      >
        {t("title")}
      </h2>
      {returned && view !== null ? (
        <Notice tone={ready ? "success" : "info"} className="w-full">
          {ready ? t("saved") : t("notConfirmed")}
        </Notice>
      ) : null}
      {view === null ? (
        <p className="text-body-sm font-sans text-fg-muted">{t("unavailable")}</p>
      ) : (
        <>
          <p className="text-body-sm font-sans text-fg-muted">
            {ready
              ? account
                ? t("ready", { account })
                : t("readyNoAccount")
              : t(view.state === "needs_details" ? "needsDetails" : "none")}
          </p>
          {ready ? (
            <Button variant="link" loading={pending} onClick={openBankDetails}>
              {t("update")}
            </Button>
          ) : (
            <Button loading={pending} onClick={openBankDetails}>
              {buttonLabel}
            </Button>
          )}
          {failed ? (
            <Notice tone="danger" className="w-full">
              {t("failed")}
            </Notice>
          ) : null}
        </>
      )}
      <DemoBadge caption="bankDetails" />
    </section>
  );
}
