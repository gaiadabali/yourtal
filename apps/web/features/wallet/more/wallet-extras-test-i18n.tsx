import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import enAU from "@/messages/en-AU/walletExtras.json";
import idID from "@/messages/id-ID/walletExtras.json";

const CATALOGUES = {
  "en-AU": { walletExtras: enAU, demo: demoEn },
  "id-ID": { walletExtras: idID, demo: demoId },
} as const;

/** Test-only: the real `walletExtras` and `demo` catalogues behind next-intl, so a test reads the shipped copy. */
export function WalletExtrasIntl({
  locale = "en-AU",
  children,
}: {
  locale?: "en-AU" | "id-ID";
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={CATALOGUES[locale]}>
      {children}
    </NextIntlClientProvider>
  );
}
