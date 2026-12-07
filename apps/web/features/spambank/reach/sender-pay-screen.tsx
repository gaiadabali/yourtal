import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { Heading } from "@yourtal/ui/heading";
import { formatMoneyAmount } from "@yourtal/ui/money-amount";
import { Notice } from "@yourtal/ui/notice";
import { PageContainer } from "@yourtal/ui/page-container";
import { Text } from "@yourtal/ui/text";
import { SenderAppealForm } from "./sender-appeal-form";
import { SenderPayInvoices } from "./sender-pay-invoices";
import { readSenderPage } from "./sender-pay-data";

/**
 * The public page a sender reaches from the pay link in a notice (no session, no locale in the
 * path): its open invoices with a Pay button each, or, if members shut the sender out, an appeal
 * form. Opening it changes nothing. It never shows anything about a member.
 */
export async function SenderPayScreen({
  domain,
  sig,
}: {
  readonly domain: string;
  readonly sig: string;
}) {
  const t = await getTranslations("spambank.senderPay");
  const [locale, format] = await Promise.all([getLocale(), getFormatter()]);
  const state = await readSenderPage(domain, sig);
  const open = state.status === "ok" ? state.page.invoices.filter((i) => i.status === "open") : [];

  return (
    <main className="min-h-dvh bg-canvas py-12">
      <PageContainer className="flex max-w-xl flex-col gap-6">
        {state.status === "invalid" ? (
          <>
            <Heading level={1} size="headline">
              {t("invalidTitle")}
            </Heading>
            <Text tone="muted">{t("invalid")}</Text>
          </>
        ) : state.status === "unavailable" ? (
          <>
            <Heading level={1} size="headline">
              {t("title")}
            </Heading>
            <Notice tone="warning">{t("unavailable")}</Notice>
          </>
        ) : (
          <>
            <Heading level={1} size="headline">
              {t("title")}
            </Heading>
            <Text>{t("intro", { domain: state.page.senderDomain })}</Text>
            <Notice tone="info" title={t("notBillTitle")}>
              {t("notBill")}
            </Notice>
            {state.page.blocked ? (
              <section aria-labelledby="sp-blocked" className="flex flex-col gap-3">
                <Heading id="sp-blocked" level={2} size="title">
                  {t("blockedTitle", { domain: state.page.senderDomain })}
                </Heading>
                <Text>{t("blockedBody")}</Text>
                {state.page.appealOpen ? (
                  <Notice tone="info">{t("appealOpen")}</Notice>
                ) : (
                  <SenderAppealForm domain={domain} sig={sig} />
                )}
              </section>
            ) : open.length === 0 ? (
              <Text tone="muted">{t("noInvoices", { domain: state.page.senderDomain })}</Text>
            ) : (
              <SenderPayInvoices
                domain={domain}
                sig={sig}
                invoices={open.map((i) => ({
                  ref: i.ref,
                  priceLabel: formatMoneyAmount(i.amountMinor, i.currency, locale),
                  expiresLabel: format.dateTime(new Date(i.expiresAt), {
                    dateStyle: "medium",
                    timeZone: "UTC",
                  }),
                }))}
              />
            )}
            <Text size="caption" tone="muted">
              {t("simulated")}
            </Text>
          </>
        )}
        <Text size="caption" tone="muted">
          {t("sender")}
        </Text>
      </PageContainer>
    </main>
  );
}
