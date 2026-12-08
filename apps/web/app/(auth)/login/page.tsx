import { getTranslations } from "next-intl/server";
import Link from "next/link";
import { AuthCard } from "@/features/auth/auth-card";
import { LoginForm } from "@/features/auth/login-form";
import { PasskeySignInButton } from "@/features/auth/passkey-sign-in-button";
import { DemoSignIn } from "@/features/auth/demo-sign-in";
import { parseReturnTo } from "@/features/onboarding/onboarding-return-to";
import { authAppBrandFor } from "@/features/auth/app-branding";
import { appBrandCard } from "@/features/auth-popup/app-brand-card";

export interface LoginPageProps {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}

/**
 * `/login` (6.2.a). Binds straight to Area A's `loginAction`
 * (`lib/api/actions.ts`) — not edited here, only imported — which already
 * sets `yt_session`/`yt_region`/`yt_locale` from the account's own profile
 * and redirects to `returnTo`.
 *
 * The form itself lives in `login-form.tsx` (6.9.b): a Server Component
 * cannot hand a native `<form>` a plain `onSubmit` closure, and that
 * closure — clearing this device's cached pages from a PREVIOUS session
 * before a new one starts — is what that file exists for.
 */
export default async function LoginPage({ searchParams }: LoginPageProps) {
  const params = await searchParams;
  const t = await getTranslations("auth.login");
  const returnTo = parseReturnTo(params["returnTo"]);
  const errorEntry = params["error"];
  const errorCode = typeof errorEntry === "string" ? errorEntry : undefined;
  // Signing in for another GOD app (Spambank, SnapApps...): both logos and its name in the heading.
  const app = authAppBrandFor(returnTo, params["app"]);
  const branded = app ? await appBrandCard(app, "signInTo") : null;

  return (
    <AuthCard
      title={branded?.title ?? t("heading")}
      description={branded?.description ?? t("intro")}
      brand={branded?.brand ?? null}
      footer={
        <>
          {t("signUpPrompt")}{" "}
          {/* Switching between sign-in and sign-up keeps where the viewer was going, and for which app. */}
          <Link
            href={
              returnTo
                ? { pathname: "/register", query: { returnTo, ...(app ? { app: app.key } : {}) } }
                : "/register"
            }
            className="text-accent-text underline underline-offset-4"
          >
            {t("signUpCta")}
          </Link>
        </>
      }
    >
      <LoginForm returnTo={returnTo ?? undefined} errorCode={errorCode} />
      <PasskeySignInButton returnTo={returnTo ?? undefined} />
      <DemoSignIn returnTo={returnTo ?? undefined} />
    </AuthCard>
  );
}
