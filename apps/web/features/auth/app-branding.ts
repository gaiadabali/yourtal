import { BRAND_ICONS, GOD_BRANDS } from "@/features/god-bar/brands";
import { GOD } from "@/features/god-bar/god";

/**
 * Whose sign-in this is, for the hosted sign-in pages (GOD apps, 2026-12-08): the app's logo
 * beside YourTal's, so a person signing in to Spambank sees Spambank and YourTal, not YourTal
 * alone. Names and logos come from the GOD brand list; an app not on it (a new OIDC client, the
 * GOD dashboard) gets the neutral GOD mark and its own registered name.
 */
export interface AuthAppBrand {
  /** `spambank`, `snapapp`, `ftr`, or `god` for the neutral mark. */
  key: string;
  name: string;
  logo: string;
  /** The brand's colour, for the thin rule above the card. */
  accent: string;
}

/* eslint-disable no-restricted-syntax -- other brands' own colours, from their approved palettes
   (god/brand-assets); YourTal's tokens have no names for them. */
const GOD_MARK: Omit<AuthAppBrand, "name"> = {
  key: "god",
  logo: "/god/god.png",
  accent: "#0F172A",
};

const ACCENTS: Record<string, string> = {
  spambank: "#0B7285",
  snapapp: "#EA542D",
  ftr: "#101529",
};
/* eslint-enable no-restricted-syntax */

/** The registered brand for `key`; null for YourTal itself and for nothing at all. */
export function authAppBrand(key: string | null | undefined, name?: string): AuthAppBrand | null {
  if (!key || key === "yourtal") return null;
  const brand = GOD_BRANDS.find((one) => one.key === key);
  if (brand === undefined) return { ...GOD_MARK, name: name ?? "GOD" };
  return {
    key: brand.key,
    name: brand.name,
    logo: BRAND_ICONS[brand.key],
    accent: ACCENTS[brand.key] ?? GOD_MARK.accent,
  };
}

/**
 * The brand for `/login` and `/register`: Spambank when the person is on their way to Mail, else
 * the `?app=` an app's sign-in screen passed along. `?app=` only picks one of the registered
 * logos above; an unknown value shows YourTal alone, never text from the address.
 */
export function authAppBrandFor(
  returnTo: string | null,
  app: string | string[] | undefined,
): AuthAppBrand | null {
  const path = returnTo?.split(/[?#]/)[0] ?? "";
  if (path === "/mail" || path.startsWith("/mail/")) return authAppBrand("spambank");
  const nested = nestedNext(returnTo)?.split(/[?#]/)[0] ?? "";
  if (nested === "/mail" || nested.startsWith("/mail/")) return authAppBrand("spambank");
  const key = Array.isArray(app) ? app[0] : app;
  if (key === "god") return authAppBrand("god", GOD.fullName);
  return key !== undefined && GOD_BRANDS.some((one) => one.key === key) ? authAppBrand(key) : null;
}

/** A popup's return (`/auth/popup-done?next=/mail`) is on its way to `next`. */
function nestedNext(returnTo: string | null): string | null {
  if (returnTo === null || !returnTo.startsWith("/auth/popup-done?")) return null;
  return new URLSearchParams(returnTo.slice(returnTo.indexOf("?") + 1)).get("next");
}
