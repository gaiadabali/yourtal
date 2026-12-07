import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import competitionsEn from "@/messages/en-AU/competitions.json";
import competitionsId from "@/messages/id-ID/competitions.json";
import libraryEn from "@/messages/en-AU/library.json";
import libraryId from "@/messages/id-ID/library.json";
import tenderEn from "@/messages/en-AU/tender.json";
import tenderId from "@/messages/id-ID/tender.json";

const CATALOGUES = {
  "en-AU": { competitions: competitionsEn, library: libraryEn, tender: tenderEn },
  "id-ID": { competitions: competitionsId, library: libraryId, tender: tenderId },
} as const;

/** Test-only: renders under the three new catalogues, in either language. */
export function renderOffers(ui: ReactNode, locale: "en-AU" | "id-ID" = "en-AU") {
  return render(
    <NextIntlClientProvider
      locale={locale}
      timeZone="Australia/Sydney"
      messages={CATALOGUES[locale]}
    >
      {ui}
    </NextIntlClientProvider>,
  );
}
