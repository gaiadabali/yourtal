import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import enAU from "@/messages/en-AU/studioHandovers.json";
import idID from "@/messages/id-ID/studioHandovers.json";

/** Test-only: the real `studioHandovers` catalogue behind next-intl, so a test reads the shipped copy. */
export function StudioHandoversIntl({
  locale = "en-AU",
  children,
}: {
  locale?: "en-AU" | "id-ID";
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ studioHandovers: locale === "en-AU" ? enAU : idID }}
    >
      {children}
    </NextIntlClientProvider>
  );
}
