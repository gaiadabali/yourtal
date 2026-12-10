import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import demoEnAU from "@/messages/en-AU/demo.json";
import demoIdID from "@/messages/id-ID/demo.json";
import messageEnAU from "@/messages/en-AU/studioAvatarMessage.json";
import messageIdID from "@/messages/id-ID/studioAvatarMessage.json";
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
      messages={{
        studioHandovers: locale === "en-AU" ? enAU : idID,
        studioAvatarMessage: locale === "en-AU" ? messageEnAU : messageIdID,
        demo: locale === "en-AU" ? demoEnAU : demoIdID,
      }}
    >
      {children}
    </NextIntlClientProvider>
  );
}
