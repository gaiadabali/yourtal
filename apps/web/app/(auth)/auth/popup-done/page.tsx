import type { Metadata } from "next";
import { PopupDone } from "@/features/auth-popup/popup-done";
import { getAuthPopupTranslator } from "@/features/auth-popup/auth-popup-i18n";
import { getDisplayLocale } from "@/i18n/get-locale";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export interface PopupDonePageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const one = (value: string | string[] | undefined): string | null =>
  typeof value === "string" ? value : null;

/**
 * `/auth/popup-done`: where a sign-in opened as a popup ends (`features/auth-popup`). The values
 * here are only ever checked, never trusted: the id must be the opener's, `next` a path on this site,
 * and `site` one of the GOD websites listed in `popup-done.tsx`.
 */
export default async function PopupDonePage({ searchParams }: PopupDonePageProps) {
  const params = await searchParams;
  const t = getAuthPopupTranslator(await getDisplayLocale());
  return (
    <PopupDone
      pid={one(params["pid"])}
      next={one(params["next"])}
      site={one(params["site"])}
      label={t("returning")}
    />
  );
}
