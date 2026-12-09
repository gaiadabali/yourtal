import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Heading } from "@yourtal/ui/heading";
import { Notice } from "@yourtal/ui/notice";
import { Text } from "@yourtal/ui/text";
import { PublicBreadcrumbs } from "@/features/public/public-breadcrumbs";
import { getPublicTranslator } from "@/features/public/public-i18n";
import {
  publicLocaleConfig,
  publicUrl,
  requirePublicLocale,
} from "@/features/public/public-locale";
import { getPublicWalletTerms } from "@/features/wallet/wallet-terms-data";

/**
 * `/[locale]/wallet-terms` (WP1-T9, OD-5). The text is the legal team's, so until they supply it
 * the page is a clearly marked placeholder, and it answers 404 unless the API says the terms are
 * published (`WALLET_TERMS_PUBLISHED`). It is its own route, not a slug of `[page]`: those are
 * built once at build time, and this one must follow a switch within a minute.
 */
export const revalidate = 60;

interface WalletTermsPageProps {
  params: Promise<{ locale: string }>;
}

export async function generateMetadata({ params }: WalletTermsPageProps): Promise<Metadata> {
  const locale = requirePublicLocale((await params).locale);
  const t = getPublicTranslator(publicLocaleConfig(locale).intlLocale);
  // A placeholder is not worth indexing.
  return {
    title: t("walletTermsPage.title"),
    description: t("walletTermsPage.description"),
    robots: { index: false },
  };
}

export default async function WalletTermsPage({ params }: WalletTermsPageProps) {
  const locale = requirePublicLocale((await params).locale);
  const terms = await getPublicWalletTerms();
  if (!terms.published) notFound();
  const t = getPublicTranslator(publicLocaleConfig(locale).intlLocale);
  const url = publicUrl(locale, "/wallet-terms");

  return (
    <>
      <PublicBreadcrumbs
        navAriaLabel={t("breadcrumbNav.ariaLabel")}
        items={[
          { name: t("breadcrumb.home"), url: publicUrl(locale, "/") },
          { name: t("walletTermsPage.title"), url },
        ]}
      />
      <article className="flex max-w-prose flex-col gap-6">
        <Heading level={1} size="display">
          {t("walletTermsPage.title")}
        </Heading>
        <Text tone="muted">{t("walletTermsPage.lead")}</Text>
        {terms.version === null ? null : (
          <Text tone="muted">{t("walletTermsPage.version", { version: terms.version })}</Text>
        )}
        <Notice tone="info" title={t("walletTermsPage.noticeTitle")}>
          <p>{t("walletTermsPage.noticeBody")}</p>
        </Notice>
      </article>
    </>
  );
}
