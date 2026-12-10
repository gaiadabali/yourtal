import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import areasEn from "@/messages/en-AU/areas.json";
import areasId from "@/messages/id-ID/areas.json";
import studioEn from "@/messages/en-AU/studio.json";
import studioId from "@/messages/id-ID/studio.json";

/** Test-only: the real `studio` and `areas` catalogues, so a test reads the shipped copy. */
export function StudioOutletsIntl({
  locale = "en-AU",
  children,
}: {
  locale?: "en-AU" | "id-ID";
  children: ReactNode;
}) {
  const en = locale === "en-AU";
  return (
    <NextIntlClientProvider
      locale={locale}
      messages={{ studio: en ? studioEn : studioId, areas: en ? areasEn : areasId }}
    >
      {children}
    </NextIntlClientProvider>
  );
}
