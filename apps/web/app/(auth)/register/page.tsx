import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { AuthCard } from "@/features/auth/auth-card";
import { RegisterForm } from "@/features/auth/register-form";
import { parseReturnTo } from "@/features/onboarding/onboarding-return-to";
import { authAppBrandFor } from "@/features/auth/app-branding";
import { appBrandCard } from "@/features/auth-popup/app-brand-card";
import { getRegion } from "@/features/region/get-region";
import { getDisplayLocale } from "@/i18n/get-locale";

export interface RegisterPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/register` (6.2.a). YourTal is 18+ only: `AuthService.register` refuses a younger date of
 * birth with `below_minimum_age`, and the form shows that as a final refusal.
 */
export default async function RegisterPage({ searchParams }: RegisterPageProps) {
  const params = await searchParams;
  const t = await getTranslations("auth.register");
  const returnTo = parseReturnTo(params["returnTo"]);
  const errorEntry = params["error"];
  const errorCode = typeof errorEntry === "string" ? errorEntry : undefined;
  const [defaultRegion, defaultLocale] = await Promise.all([getRegion(), getDisplayLocale()]);
  // Signing up for another GOD app (Spambank, SnapApps...): both logos and its name in the heading.
  const app = authAppBrandFor(returnTo, params["app"]);
  const branded = app ? await appBrandCard(app, "signUpFor") : null;

  return (
    <AuthCard
      title={branded?.title ?? t("heading")}
      description={branded?.description ?? t("intro")}
      brand={branded?.brand ?? null}
      footer={
        <>
          {t("signInPrompt")}{" "}
          {/* Switching between sign-in and sign-up keeps where the viewer was going, and for which app. */}
          <Link
            href={
              returnTo
                ? { pathname: "/login", query: { returnTo, ...(app ? { app: app.key } : {}) } }
                : "/login"
            }
            className="text-accent-text underline underline-offset-4"
          >
            {t("signInCta")}
          </Link>
        </>
      }
    >
      <RegisterForm
        returnTo={returnTo}
        defaultRegion={defaultRegion}
        defaultLocale={defaultLocale}
        {...(errorCode ? { errorCode } : {})}
      />
    </AuthCard>
  );
}
