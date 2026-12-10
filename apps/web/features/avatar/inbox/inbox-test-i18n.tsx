import type { ReactNode } from "react";
import { NextIntlClientProvider } from "next-intl";
import avatarInboxEn from "@/messages/en-AU/avatarInbox.json";
import avatarInboxId from "@/messages/id-ID/avatarInbox.json";
import demoEn from "@/messages/en-AU/demo.json";
import demoId from "@/messages/id-ID/demo.json";

const CATALOGUES = {
  "en-AU": { avatarInbox: avatarInboxEn, demo: demoEn },
  "id-ID": { avatarInbox: avatarInboxId, demo: demoId },
} as const;

/** Test-only: the real `avatarInbox` and `demo` catalogues behind next-intl, so a test reads the shipped copy. */
export function InboxIntl({
  locale = "en-AU",
  children,
}: {
  locale?: "en-AU" | "id-ID";
  children: ReactNode;
}) {
  return (
    <NextIntlClientProvider
      locale={locale}
      timeZone="Australia/Sydney"
      messages={CATALOGUES[locale]}
    >
      {children}
    </NextIntlClientProvider>
  );
}
