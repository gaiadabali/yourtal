import type { ReactNode } from "react";
import { BrandWordmark } from "@yourtal/ui/brand/wordmark";
import { Card, CardContent, CardHeader } from "@yourtal/ui/card";
import { Heading } from "@yourtal/ui/heading";
import { Mascot } from "@yourtal/ui/brand/mascot";
import { Text } from "@yourtal/ui/text";
import type { AuthAppBrand } from "./app-branding";

export interface AuthCardProps {
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  /**
   * The app this sign-in is for (Spambank, SnapApps, ...): its logo shows beside YourTal's, so
   * the person sees both names (GOD apps, 2026-12-08). Omitted on YourTal's own sign-in.
   */
  brand?: { app: AuthAppBrand; label: string } | null;
}

/**
 * The shared centred-card shell every (auth) screen renders inside (6.2.a):
 * the logo, the mascot, one heading, one place for a "sign in instead" link.
 * Server-rendered — nothing here needs client state.
 */
export function AuthCard({ title, description, children, footer, brand }: AuthCardProps) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-8 px-gutter-sm py-12">
      {/* Not a link: "/" resolves through `route-redirects.ts` depending on
          sign-in state, and every (auth) screen is reached in exactly the
          state that redirect is for — nothing here to navigate to instead. */}
      {brand ? (
        <AppLogos app={brand.app} label={brand.label} />
      ) : (
        <div className="flex flex-col items-center gap-5">
          <BrandWordmark size="md" />
          {/* Beside the heading below, which says what this screen is for: decorative. */}
          <Mascot size="md" />
        </div>
      )}
      <Card
        variant="plain"
        className="w-full max-w-md"
        style={brand ? { borderTop: `4px solid ${brand.app.accent}` } : undefined}
      >
        <CardHeader>
          {/* A real <h1>: this card IS the page's content, so its title is
              the page's own heading, not CardTitle's default h3. */}
          <Heading level={1} size="headline">
            {title}
          </Heading>
          {description ? <Text tone="muted">{description}</Text> : null}
        </CardHeader>
        <CardContent className="flex flex-col gap-5">{children}</CardContent>
      </Card>
      {footer ? (
        <div className="text-center text-body-sm font-sans text-fg-muted">{footer}</div>
      ) : null}
    </main>
  );
}

/** The app's logo and YourTal's, side by side on light tiles (both marks are drawn for light grounds). */
function AppLogos({ app, label }: { app: AuthAppBrand; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex items-center gap-3" data-app-brand={app.key}>
      <span className="flex size-16 items-center justify-center rounded-card bg-white p-2 shadow-1">
        <img src={app.logo} alt="" width={48} height={48} className="size-12" />
      </span>
      <span aria-hidden="true" className="text-title font-sans text-fg-muted">
        +
      </span>
      <span className="flex size-16 items-center justify-center rounded-card bg-white p-2 shadow-1">
        <img src="/brand/yourtal-mark.svg" alt="" width={48} height={48} className="size-12" />
      </span>
    </div>
  );
}
