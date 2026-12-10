import type { MerchantLocale } from "./merchant-device";
import { getMerchantTranslator } from "./merchant-i18n";

/** The cash spend panel's own lines (`merchant.cashSpend.*`), in the device's language. */
export interface OutletSpendCopy {
  manualCodeLabel: string;
  manualCodeHelp: string;
  manualCodePlaceholder: string;
  lookUpButton: string;
  scanHint: string;
  lookingUp: string;
  foundHeading: string;
  foundBody: string;
  outletLabel: string;
  memberCashLabel: string;
  upliftLabel: string;
  totalLabel: string;
  confirmButton: string;
  processing: string;
  successHeading: string;
  /** `{amount}` is the amount to take off the bill, already formatted. */
  successBody: (amount: string) => string;
  newSpendButton: string;
  notFound: { heading: string; body: string };
  expired: { heading: string; body: string };
  alreadyUsed: { heading: string; body: string };
  closed: { heading: string; body: string };
  insufficientCash: { heading: string; body: string };
  network: { heading: string; body: string };
}

export function getOutletSpendCopy(locale: MerchantLocale): OutletSpendCopy {
  const t = getMerchantTranslator(locale);
  return {
    manualCodeLabel: t("cashSpend.manualCodeLabel"),
    manualCodeHelp: t("cashSpend.manualCodeHelp"),
    manualCodePlaceholder: t("cashSpend.manualCodePlaceholder"),
    lookUpButton: t("cashSpend.lookUpButton"),
    scanHint: t("cashSpend.scanHint"),
    lookingUp: t("cashSpend.lookingUp"),
    foundHeading: t("cashSpend.foundHeading"),
    foundBody: t("cashSpend.foundBody"),
    outletLabel: t("cashSpend.outletLabel"),
    memberCashLabel: t("cashSpend.memberCashLabel"),
    upliftLabel: t("cashSpend.upliftLabel"),
    totalLabel: t("cashSpend.totalLabel"),
    confirmButton: t("cashSpend.confirmButton"),
    processing: t("cashSpend.processing"),
    successHeading: t("cashSpend.successHeading"),
    successBody: (amount) => t("cashSpend.successBody", { amount }),
    newSpendButton: t("cashSpend.newSpendButton"),
    notFound: {
      heading: t("cashSpend.error.notFound.heading"),
      body: t("cashSpend.error.notFound.body"),
    },
    expired: {
      heading: t("cashSpend.error.expired.heading"),
      body: t("cashSpend.error.expired.body"),
    },
    alreadyUsed: {
      heading: t("cashSpend.error.alreadyUsed.heading"),
      body: t("cashSpend.error.alreadyUsed.body"),
    },
    closed: {
      heading: t("cashSpend.error.closed.heading"),
      body: t("cashSpend.error.closed.body"),
    },
    insufficientCash: {
      heading: t("cashSpend.error.insufficientCash.heading"),
      body: t("cashSpend.error.insufficientCash.body"),
    },
    network: {
      heading: t("cashSpend.error.network.heading"),
      body: t("cashSpend.error.network.body"),
    },
  };
}
