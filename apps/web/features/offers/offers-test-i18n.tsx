import type { ReactNode } from "react";
import { render } from "@testing-library/react";
import { NextIntlClientProvider } from "next-intl";
import competitionsEn from "@/messages/en-AU/competitions.json";
import competitionsId from "@/messages/id-ID/competitions.json";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";
import libraryEn from "@/messages/en-AU/library.json";
import libraryId from "@/messages/id-ID/library.json";
import avatarMessageEn from "@/messages/en-AU/studioAvatarMessage.json";
import avatarMessageId from "@/messages/id-ID/studioAvatarMessage.json";
import studioEn from "@/messages/en-AU/studio.json";
import studioId from "@/messages/id-ID/studio.json";
import tenderEn from "@/messages/en-AU/tender.json";
import tenderId from "@/messages/id-ID/tender.json";

const CATALOGUES = {
  "en-AU": {
    competitions: competitionsEn,
    demo: demoEn,
    library: libraryEn,
    studio: studioEn,
    studioAvatarMessage: avatarMessageEn,
    tender: tenderEn,
  },
  "id-ID": {
    competitions: competitionsId,
    demo: demoId,
    library: libraryId,
    studio: studioId,
    studioAvatarMessage: avatarMessageId,
    tender: tenderId,
  },
} as const;

/** Test-only: renders under the offers catalogues, in either language. */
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
