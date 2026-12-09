"use client";

import { useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import type { Currency } from "@yourtal/contracts/money/currency";
import type { OutletSpendView, PartnerOutlet } from "@yourtal/contracts/reward/partner-outlet";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Notice } from "@yourtal/ui/notice";
import { DemoBadge } from "@/features/shell/demo-badge";
import { TermsAcceptSheet } from "../terms-accept-sheet";
import { createOutletSpendAction } from "../wallet-plus-actions";
import { formatClockTime, formatShortDate, type SupportedLocale } from "../wallet-format";
import { formatMinor, outletWorth, parseMajorToMinor, upliftPreviewMinor } from "../wallet-money";
import { OutletFundingLines } from "./outlet-funding";

/** How long a spend code lasts at the counter (mirrors the contract's OUTLET_SPEND_TTL_MINUTES). */
const CODE_MINUTES = 15;

export interface OutletsPanelProps {
  outlets: readonly PartnerOutlet[];
  spends: readonly OutletSpendView[];
  /** The list's `simulated` marker: spends are paid in demo cash. */
  simulated: boolean;
  cash: { currency: Currency; availableMinor: number };
}

function useFundingLabels(outletName: string) {
  const t = useTranslations("walletExtras.outlets");
  return {
    yourCash: t("funding.yourCash"),
    addedBy: t("funding.addedBy", { outlet: outletName }),
    counterValue: t("funding.counterValue"),
  };
}

/** The code the counter looks up: big, and plain text, shown once with the funding lines. */
function IssuedCode({ spend }: { spend: OutletSpendView }) {
  const t = useTranslations("walletExtras.outlets");
  const locale = useLocale() as SupportedLocale;
  const labels = useFundingLabels(spend.outletName);
  return (
    <section
      aria-labelledby="outlet-code-heading"
      className="flex flex-col gap-3 rounded-card border border-border bg-surface-raised p-4"
    >
      <h2 id="outlet-code-heading" className="font-display text-title font-bold text-fg">
        {t("codeHeading", { outlet: spend.outletName })}
      </h2>
      {spend.simulated ? <DemoBadge /> : null}
      <p
        data-testid="outlet-spend-code"
        className="select-all break-all font-mono text-display font-bold tracking-widest text-fg"
      >
        {spend.code}
      </p>
      <OutletFundingLines
        currency={spend.funding.currency}
        memberCashMinor={spend.funding.memberCashMinor}
        businessUpliftMinor={spend.funding.businessUpliftMinor}
        counterValueMinor={spend.funding.counterValueMinor}
        locale={locale}
        labels={labels}
      />
      <p className="text-body-sm font-sans text-fg-muted">
        {t("codeNote", { minutes: CODE_MINUTES })}{" "}
        {t("expiresAt", { time: formatClockTime(spend.expiresAt, locale) })}
      </p>
    </section>
  );
}

function SpendForm({
  outlet,
  availableMinor,
  onIssued,
}: {
  outlet: PartnerOutlet;
  availableMinor: number;
  onIssued: (spend: OutletSpendView) => void;
}) {
  const t = useTranslations("walletExtras.outlets");
  const common = useTranslations("walletExtras.common");
  const locale = useLocale() as SupportedLocale;
  const [pending, startTransition] = useTransition();
  const [amount, setAmount] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [termsDone, setTermsDone] = useState(false);
  const termsT = useTranslations("walletExtras.terms");
  const { currency } = outlet;
  const minor = parseMajorToMinor(amount, currency);
  const uplift =
    minor === null ? 0 : upliftPreviewMinor(minor, outlet.upliftBps, outlet.upliftBudgetLeftMinor);
  const labels = useFundingLabels(outlet.name);

  function submit(event: React.SyntheticEvent) {
    event.preventDefault();
    setTermsDone(false);
    if (minor === null) {
      return setError(t("invalidAmount", { example: formatMinor(1_000, currency, locale) }));
    }
    if (minor > availableMinor) return setError(t("refusal.insufficient_cash"));
    setError(null);
    startTransition(async () => {
      const result = await createOutletSpendAction(outlet.outletId, { amountMinor: minor });
      if (!result.ok) {
        setError(
          result.code === "insufficient_cash" ||
            result.code === "cash_sim_disabled" ||
            result.code === "terms_not_accepted"
            ? t(`refusal.${result.code}`)
            : common("failed"),
        );
        if (result.code === "terms_not_accepted") setTermsOpen(true);
        return;
      }
      setAmount("");
      onIssued(result.value);
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-3" noValidate>
      <Input
        label={t("amountLabel", { currency })}
        inputMode="decimal"
        autoComplete="off"
        value={amount}
        onChange={(event) => setAmount(event.target.value)}
        helpText={t("amountHelp", { available: formatMinor(availableMinor, currency, locale) })}
        {...(error === null ? {} : { errorMessage: error })}
      />
      {minor === null ? null : (
        <OutletFundingLines
          currency={currency}
          memberCashMinor={minor}
          businessUpliftMinor={uplift}
          counterValueMinor={minor + uplift}
          locale={locale}
          labels={labels}
        />
      )}
      {termsDone ? <Notice tone="success">{termsT("accepted")}</Notice> : null}
      <Button type="submit" className="w-fit" loading={pending}>
        {t("create")}
      </Button>
      <TermsAcceptSheet
        feature="outlets"
        open={termsOpen}
        onOpenChange={setTermsOpen}
        onAccepted={() => {
          setTermsOpen(false);
          setError(null);
          setTermsDone(true);
        }}
      />
    </form>
  );
}

function SpendRow({ spend }: { spend: OutletSpendView }) {
  const t = useTranslations("walletExtras.outlets");
  const locale = useLocale() as SupportedLocale;
  const labels = useFundingLabels(spend.outletName);
  return (
    <li className="flex flex-col gap-2 rounded-card border border-border-subtle bg-surface p-3 font-sans">
      <div className="flex items-baseline justify-between gap-3 text-body-sm">
        <span className="flex flex-col">
          <span className="font-semibold text-fg">{spend.outletName}</span>
          <span className="text-fg-muted">{formatShortDate(spend.createdAt, locale)}</span>
        </span>
        <span className="font-semibold text-fg">{t(`state.${spend.state}`)}</span>
      </div>
      <OutletFundingLines
        currency={spend.funding.currency}
        memberCashMinor={spend.funding.memberCashMinor}
        businessUpliftMinor={spend.funding.businessUpliftMinor}
        counterValueMinor={spend.funding.counterValueMinor}
        locale={locale}
        labels={labels}
      />
    </li>
  );
}

/** Partner outlets with their uplift, the spend flow that ends in a counter code, and the spends so far. */
export function OutletsPanel({ outlets, spends, simulated, cash }: OutletsPanelProps) {
  const t = useTranslations("walletExtras.outlets");
  const locale = useLocale() as SupportedLocale;
  const router = useRouter();
  const [issued, setIssued] = useState<OutletSpendView | null>(null);
  const history = [...spends].sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return (
    <div className="flex flex-col gap-8">
      {simulated ? <DemoBadge caption="outlets" /> : null}
      {issued ? <IssuedCode spend={issued} /> : null}

      {outlets.length === 0 ? (
        <p className="text-body font-sans text-fg-muted">{t("none")}</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {outlets.map((outlet) => {
            const { base, worth } = outletWorth(outlet.upliftBps, outlet.currency, locale);
            return (
              <li
                key={outlet.outletId}
                className="flex flex-col gap-3 rounded-card border border-border-subtle bg-surface p-4"
              >
                <div className="flex flex-col gap-0.5">
                  <h2 className="text-body font-sans font-semibold text-fg">{outlet.name}</h2>
                  <p className="text-body-sm font-sans text-fg-muted">{outlet.district}</p>
                  <p className="text-body-sm font-sans font-semibold text-accent-text">
                    {t("worth", { base, worth })}
                  </p>
                </div>
                <SpendForm
                  outlet={outlet}
                  availableMinor={cash.availableMinor}
                  onIssued={(spend) => {
                    setIssued(spend);
                    router.refresh();
                  }}
                />
              </li>
            );
          })}
        </ul>
      )}

      <section aria-labelledby="outlet-spends" className="flex flex-col gap-3">
        <h2 id="outlet-spends" className="font-display text-title font-bold text-fg">
          {t("spends")}
        </h2>
        {history.length === 0 ? (
          <p className="text-body-sm font-sans text-fg-muted">{t("noSpends")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {history.map((spend) => (
              <SpendRow key={spend.spendId} spend={spend} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
