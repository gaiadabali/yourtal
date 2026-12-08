"use client";

import type { MouseEvent, ReactNode } from "react";
import type { DisplayLocale } from "@yourtal/contracts/identity/user-profile";
import { Button } from "@yourtal/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@yourtal/ui/dialog";
import { getAuthPopupTranslator } from "./auth-popup-i18n";
import { popupDonePath } from "./god-auth-popup";
import { useAuthPopup } from "./use-auth-popup";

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
  const t = getAuthPopupTranslator(locale);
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
      <Dialog open={phase !== "idle"} onOpenChange={(open) => (open ? undefined : cancel())}>
        <DialogContent hideClose data-testid="auth-popup-dialog">
          <DialogHeader>
            <DialogTitle>{closed ? t("closedTitle") : t("waitingTitle")}</DialogTitle>
            <DialogDescription aria-live="polite">
              {closed ? t("closedBody") : t("waitingBody")}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-4 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                if (!reopen()) window.location.assign(fullPage);
              }}
            >
              {closed ? t("openAgain") : t("show")}
            </Button>
            <Button type="button" variant="ghost" onClick={cancel}>
              {t("cancel")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
