"use client";

import type { MouseEvent, ReactNode } from "react";
import type { DisplayLocale } from "@yourtal/contracts/identity/user-profile";
import dynamic from "next/dynamic";
import { popupDonePath } from "./god-auth-popup";
import { useAuthPopup } from "./use-auth-popup";

// The modal is fetched only once a window opens, so the top bar on every page stays light.
const AuthPopupDialog = dynamic(() => import("./auth-popup-dialog"), { ssr: false });

export interface AuthPopupLinkProps {
  /** `/login` or `/register`: the page the window opens, and the full page without one. */
  pathname: "/login" | "/register";
  /** The full-page link, when it is not `pathname?returnTo=next`. */
  href?: string;
  /** Where to land once signed in. A path on this site. */
  next: string;
  /** The app the sign-in is for, when it is not YourTal itself (`spambank`): the window shows its logo too. */
  app?: string;
  locale: DisplayLocale;
  className?: string;
  children: ReactNode;
}

function href(pathname: string, returnTo: string, app?: string): string {
  const query = new URLSearchParams({ returnTo });
  if (app) query.set("app", app);
  return `${pathname}?${query.toString()}`;
}

/**
 * Log in / Sign up as a popup window (GOD apps, 2026-12-08). A real link to the full page, so it
 * works before hydration, without JavaScript, on a small screen and when popups are blocked. With a
 * window open, the page shows a modal "Continue in the window that opened" with Show and Cancel.
 */
export function AuthPopupLink({
  pathname,
  href: fullPageHref,
  next,
  app,
  locale,
  className,
  children,
}: AuthPopupLinkProps) {
  const { phase, start, reopen, cancel } = useAuthPopup();
  const fullPage = fullPageHref ?? href(pathname, next, app);

  function onClick(event: MouseEvent<HTMLAnchorElement>) {
    if (event.defaultPrevented || event.button !== 0) return;
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const opened = start((pid) => href(pathname, popupDonePath(pid, next), app));
    if (opened) event.preventDefault();
  }

  const closed = phase === "closed";
  return (
    <>
      <a href={fullPage} onClick={onClick} className={className}>
        {children}
      </a>
      {phase === "idle" ? null : (
        <AuthPopupDialog
          closed={closed}
          locale={locale}
          onShow={() => {
            if (!reopen()) window.location.assign(fullPage);
          }}
          onCancel={cancel}
        />
      )}
    </>
  );
}
