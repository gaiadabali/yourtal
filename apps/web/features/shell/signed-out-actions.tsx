"use client";

import type { SupportedLocale } from "./nav-i18n";
import { AuthPopupLink } from "@/features/auth-popup/auth-popup-link";
import { getAuthPopupTranslator } from "@/features/auth-popup/auth-popup-i18n";

/**
 * Log in and Sign up in the signed-out top bar (GOD apps, 2026-12-08): both open the sign-in as a
 * popup window, and are plain links without one. Its own chunk, so signed-in pages never load it.
 */
export default function SignedOutActions({
  locale,
  cta,
}: {
  locale: SupportedLocale;
  cta: { href: string; label: string };
}) {
  return (
    <>
      <AuthPopupLink
        pathname="/login"
        next="/home"
        locale={locale}
        className="hidden h-8 shrink-0 items-center px-2 text-label font-sans font-semibold text-fg-muted hover:text-fg min-[380px]:inline-flex"
      >
        {getAuthPopupTranslator(locale)("logIn")}
      </AuthPopupLink>
      <AuthPopupLink
        pathname="/register"
        href={cta.href}
        next="/home"
        locale={locale}
        className="inline-flex h-8 shrink-0 items-center rounded-pill bg-accent px-3 text-label font-sans font-bold text-fg-on-accent"
      >
        {cta.label}
      </AuthPopupLink>
    </>
  );
}
