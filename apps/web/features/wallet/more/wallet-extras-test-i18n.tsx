import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import enAU from "@/messages/en-AU/walletExtras.json";
import idID from "@/messages/id-ID/walletExtras.json";

const CATALOGUES = { "en-AU": enAU, "id-ID": idID } as const;

/** Test-only: the real `walletExtras` catalogue behind next-intl, so a test reads the shipped copy. */
export function WalletExtrasIntl({
  locale = "en-AU",
  children,
}: {
  locale?: "en-AU" | "id-ID";
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider locale={locale} messages={{ walletExtras: CATALOGUES[locale] }}>
      {children}
    </NextIntlClientProvider>
  );
}
