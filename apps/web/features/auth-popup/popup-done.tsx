"use client";

import { useEffect } from "react";
import { Text } from "@yourtal/ui/text";
import { GOD_BRANDS } from "@/features/god-bar/brands";
import { finishInPopup } from "./god-auth-popup";

/**
 * The GOD websites that may open YourTal's sign-in in a popup of their own (Spambank's and
 * YourTal's sites), from the brand list: every other opener must be on this origin. Named by key
 * (`?site=spambank`), never by URL: a `returnTo` may not carry one.
 */
const WEBSITE_KEYS = ["yourtal", "spambank"] as const;

export const WEBSITE_OPENER_ORIGINS: readonly string[] = GOD_BRANDS.filter((brand) =>
  (WEBSITE_KEYS as readonly string[]).includes(brand.key),
).map((brand) => new URL(brand.url).origin);

/** The opening website's origin for `?site=`, or null for this origin (or a key not listed). */
export function websiteOrigin(site: string | null): string | null {
  if (site === null || !(WEBSITE_KEYS as readonly string[]).includes(site)) return null;
  const brand = GOD_BRANDS.find((one) => one.key === site);
  return brand ? new URL(brand.url).origin : null;
}

export interface PopupDoneProps {
  pid: string | null;
  next: string | null;
  /** `?site=`: the GOD website that opened the window, by brand key. */
  site: string | null;
  label: string;
}

/** Hands the finished sign-in back to the tab that opened this window, or carries on here. */
export function PopupDone({ pid, next, site, label }: PopupDoneProps) {
  useEffect(() => {
    finishInPopup(window, {
      pid,
      next,
      openerOrigin: websiteOrigin(site),
      allowedOrigins: WEBSITE_OPENER_ORIGINS,
      fallback: "/home",
    });
  }, [pid, next, site]);
  return (
    <main className="flex flex-1 items-center justify-center p-8">
      <Text role="status" tone="muted">
        {label}
      </Text>
    </main>
  );
}
