"use client";

import { useLocale } from "next-intl";
import type { DisplayLocale } from "@yourtal/contracts/identity/user-profile";
import type { InteractionClient } from "@yourtal/contracts/oidc/interaction";
import { authAppBrand } from "@/features/auth/app-branding";
import type { AuthCardProps } from "@/features/auth/auth-card";
import { getAuthPopupTranslator } from "@/features/auth-popup/auth-popup-i18n";

/**
 * The app's logo beside YourTal's on the sign-in screens (GOD apps, 2026-12-08), from the brand the
 * client registry names. A client with none, or one the web does not know, shows the GOD mark.
 */
export function useConnectBrand(client: InteractionClient): NonNullable<AuthCardProps["brand"]> {
  const t = getAuthPopupTranslator(useLocale() as DisplayLocale);
  const app = authAppBrand(client.brand ?? "god", client.name) ?? authAppBrand("god", client.name);
  // `authAppBrand` is null only for YourTal itself, which never signs in to itself here.
  const brand = app as NonNullable<typeof app>;
  return { app: brand, label: t("logos", { app: brand.name }) };
}
