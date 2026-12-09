import type { MerchantLocale } from "./merchant-device";
import { getMerchantTranslator } from "./merchant-i18n";

/** The reward pickup panel's own lines (`merchant.pickup.*`), in the device's language. */
export interface PickupCopy {
  manualCodeLabel: string;
  manualCodeHelp: string;
  manualCodePlaceholder: string;
  lookUpButton: string;
  scanHint: string;
  lookingUp: string;
  foundHeading: string;
  foundBody: string;
  itemLabel: string;
  quantityLabel: string;
  avatarLabel: string;
  confirmButton: string;
  processing: string;
  successHeading: string;
  newPickupButton: string;
  notFound: { heading: string; body: string };
  expired: { heading: string; body: string };
  alreadyUsed: { heading: string; body: string };
  featureOff: { heading: string; body: string };
  network: { heading: string; body: string };
}

export function getPickupCopy(locale: MerchantLocale): PickupCopy {
  const t = getMerchantTranslator(locale);
  return {
    manualCodeLabel: t("pickup.manualCodeLabel"),
    manualCodeHelp: t("pickup.manualCodeHelp"),
    manualCodePlaceholder: t("pickup.manualCodePlaceholder"),
    lookUpButton: t("pickup.lookUpButton"),
    scanHint: t("pickup.scanHint"),
    lookingUp: t("pickup.lookingUp"),
    foundHeading: t("pickup.foundHeading"),
    foundBody: t("pickup.foundBody"),
    itemLabel: t("pickup.itemLabel"),
    quantityLabel: t("pickup.quantityLabel"),
    avatarLabel: t("pickup.avatarLabel"),
    confirmButton: t("pickup.confirmButton"),
    processing: t("pickup.processing"),
    successHeading: t("pickup.successHeading"),
    newPickupButton: t("pickup.newPickupButton"),
    notFound: {
      heading: t("pickup.error.notFound.heading"),
      body: t("pickup.error.notFound.body"),
    },
    expired: { heading: t("pickup.error.expired.heading"), body: t("pickup.error.expired.body") },
    alreadyUsed: {
      heading: t("pickup.error.alreadyUsed.heading"),
      body: t("pickup.error.alreadyUsed.body"),
    },
    featureOff: {
      heading: t("pickup.error.featureOff.heading"),
      body: t("pickup.error.featureOff.body"),
    },
    network: { heading: t("error.networkError.heading"), body: t("error.networkError.body") },
  };
}
