import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import handoversEn from "@/messages/en-AU/handovers.json";
import handoversId from "@/messages/id-ID/handovers.json";

const CATALOGUES = {
  "en-AU": { handovers: handoversEn, demo: demoEn },
  "id-ID": { handovers: handoversId, demo: demoId },
} as const;

/** Test-only: the real `handovers` and `demo` catalogues behind next-intl, so a test reads the shipped copy. */
export function HandoversIntl({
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
