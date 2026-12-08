import { getDisplayLocale } from "@/i18n/get-locale";
import type { AuthAppBrand } from "@/features/auth/app-branding";
import type { AuthCardProps } from "@/features/auth/auth-card";
import { getAuthPopupTranslator } from "./auth-popup-i18n";

/** The heading and the logo pair for a sign-in or sign-up on behalf of another GOD app. */
export async function appBrandCard(
  app: AuthAppBrand,
  heading: "signInTo" | "signUpFor",
): Promise<{ title: string; description: string; brand: NonNullable<AuthCardProps["brand"]> }> {
  const t = getAuthPopupTranslator(await getDisplayLocale());
  return {
    title: t(heading, { app: app.name }),
    description: t("oneAccount", { app: app.name }),
    brand: { app, label: t("logos", { app: app.name }) },
  };
}
