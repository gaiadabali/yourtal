"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useLocale, useTranslations } from "next-intl";
import type {
  CashRequestDirection,
  CashRequestView,
  WalletCashDetail,
} from "@yourtal/contracts/reward/wallet-cash";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { Notice } from "@yourtal/ui/notice";
import { SegmentedControl } from "@yourtal/ui/segmented-control";
import { useRouter } from "next/navigation";
import { DemoBadge } from "@/features/shell/demo-badge";
import { TermsAcceptSheet } from "../terms-accept-sheet";
import { createCashRequestAction } from "../wallet-plus-actions";
import { formatShortDate, type SupportedLocale } from "../wallet-format";
import { formatMinor, parseMajorToMinor } from "../wallet-money";
import { maskedAccount, PAYOUT_ACCOUNT_ANCHOR } from "./payout-account-card";

export interface CashPanelProps {
  detail: WalletCashDetail;
  initialDirection: CashRequestDirection;
  /** The payout account card (WP1-T7), when the API offers one; shown above the form. */
  accountCard?: ReactNode;
}

type Problem = { kind: "amount" } | { kind: "refusal"; code: string } | { kind: "failed" };

/** What the page can already tell, so a plain miss costs no round trip. The server decides in the end. */
function localRefusal(
  direction: CashRequestDirection,
  minor: number,
  detail: WalletCashDetail,
): string | null {
  if (direction === "top_up") {
    if (minor < detail.minTopUpMinor) return "below_minimum";
    return minor > detail.maxTopUpMinor ? "above_maximum" : null;
  }
  if (minor < detail.minCashOutMinor) return "below_minimum";
  return minor > detail.availableMinor ? "insufficient_cash" : null;
}

/** Top up and cash out: an amount in major units, a refusal said in plain words, then the request history. */
export function CashPanel({ detail, initialDirection, accountCard }: CashPanelProps) {
  const t = useTranslations("walletExtras.cash");
  const common = useTranslations("walletExtras.common");
  const locale = useLocale() as SupportedLocale;
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  // OD-3: top-up stays switched off unless the API says otherwise; then only cash out is offered.
  const [direction, setDirection] = useState<CashRequestDirection>(
    detail.topUpEnabled ? initialDirection : "cash_out",
  );
  const [amount, setAmount] = useState("");
  const [problem, setProblem] = useState<Problem | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const termsT = useTranslations("walletExtras.terms");
  const { currency } = detail;
  const money = (n: number) => formatMinor(n, currency, locale);
  const min = direction === "top_up" ? detail.minTopUpMinor : detail.minCashOutMinor;
  const topUp = direction === "top_up";

  function refusalText(code: string): string {
    switch (code) {
      case "below_minimum":
        return t(topUp ? "refusal.below_minimum_top_up" : "refusal.below_minimum_cash_out", {
          min: money(min),
        });
      case "above_maximum":
        return t("refusal.above_maximum", { max: money(detail.maxTopUpMinor) });
      case "insufficient_cash":
        return t("refusal.insufficient_cash", { available: money(detail.availableMinor) });
      case "identity_check_required":
      case "payout_account_needed":
      case "terms_not_accepted":
      case "cash_sim_disabled":
        return t(`refusal.${code}`);
      default:
        return common("failed");
    }
  }

  function submit(event: React.SyntheticEvent) {
    event.preventDefault();
    setDone(null);
    const minor = parseMajorToMinor(amount, currency);
    if (minor === null) return setProblem({ kind: "amount" });
    const refusal = localRefusal(direction, minor, detail);
    if (refusal) return setProblem({ kind: "refusal", code: refusal });
    setProblem(null);
    startTransition(async () => {
      const result = await createCashRequestAction({ direction, amountMinor: minor });
      if (!result.ok) {
        if (result.code === "terms_not_accepted") setTermsOpen(true);
        setProblem(
          result.code === "failed" ? { kind: "failed" } : { kind: "refusal", code: result.code },
        );
        return;
      }
      setAmount("");
      setDone(t(topUp ? "requestedTopUp" : "requestedCashOut", { amount: money(minor) }));
      router.refresh();
    });
  }

  const requests = [...detail.requests].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const message =
    problem === null
      ? undefined
      : problem.kind === "amount"
        ? t("invalidAmount", { example: money(min) })
        : problem.kind === "failed"
          ? common("failed")
          : refusalText(problem.code);
  const refusedFor = problem?.kind === "refusal" ? problem.code : null;
  const identity = refusedFor === "identity_check_required";
  const needsBank = refusedFor === "payout_account_needed";

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="cash-balance" className="flex flex-col gap-1">
        <h2 id="cash-balance" className="text-label font-sans font-semibold text-fg-muted">
          {t("available")}
        </h2>
        <p className="font-display text-headline font-bold text-fg">
          {money(detail.availableMinor)}
        </p>
        {detail.simulated ? <DemoBadge caption="cash" /> : null}
        {detail.pendingMinor > 0 ? (
          <p className="text-body-sm font-sans text-fg-muted">
            {t("onHold", { amount: money(detail.pendingMinor) })}
          </p>
        ) : null}
      </section>

      {accountCard}

      <form onSubmit={submit} className="flex flex-col gap-4" noValidate>
        {detail.topUpEnabled ? (
          <SegmentedControl<CashRequestDirection>
            label={t("direction")}
            value={direction}
            onChange={(next) => {
              setDirection(next);
              setProblem(null);
              setDone(null);
            }}
            options={[
              { value: "top_up", label: t("topUp") },
              { value: "cash_out", label: t("cashOut") },
            ]}
          />
        ) : null}
        {detail.simulated && !topUp ? <DemoBadge caption="cashOut" /> : null}
        <Input
          label={t("amountLabel", { currency })}
          inputMode="decimal"
          autoComplete="off"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          helpText={
            topUp
              ? t("helpTopUp", { min: money(min), max: money(detail.maxTopUpMinor) })
              : t("helpCashOut", { min: money(min), available: money(detail.availableMinor) })
          }
          {...(message === undefined ? {} : { errorMessage: message })}
        />
        {identity ? (
          <a
            href="/me"
            className="w-fit text-label font-sans font-semibold text-accent-text hover:underline"
          >
            {t("goToAccount")}
          </a>
        ) : null}
        {needsBank ? (
          <a
            href={`#${PAYOUT_ACCOUNT_ANCHOR}`}
            className="w-fit text-label font-sans font-semibold text-accent-text hover:underline"
          >
            {t("goToBankDetails")}
          </a>
        ) : null}
        <Button type="submit" className="w-fit" loading={pending}>
          {t(topUp ? "submitTopUp" : "submitCashOut")}
        </Button>
        {done ? <Notice tone="success">{done}</Notice> : null}
      </form>
      <TermsAcceptSheet
        feature="cash_out"
        open={termsOpen}
        onOpenChange={setTermsOpen}
        onAccepted={() => {
          setTermsOpen(false);
          setProblem(null);
          setDone(termsT("accepted"));
        }}
      />

      <section aria-labelledby="cash-requests" className="flex flex-col gap-3">
        <h2 id="cash-requests" className="font-display text-title font-bold text-fg">
          {t("requests")}
        </h2>
        {requests.length === 0 ? (
          <p className="text-body-sm font-sans text-fg-muted">{t("noRequests")}</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {requests.map((r) => (
              <RequestRow key={r.requestId} request={r} locale={locale} demo={detail.simulated} />
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function RequestRow({
  request,
  locale,
  demo,
}: {
  request: CashRequestView;
  locale: SupportedLocale;
  demo: boolean;
}) {
  const t = useTranslations("walletExtras.cash");
  // A cash-out through the payout driver reads from its own status (WP1-T6).
  // Otherwise a settled demo cash-out was not paid to anyone, so it never says "Paid".
  const { payout } = request;
  const state =
    demo && request.direction === "cash_out" && request.state === "paid"
      ? "demoPaid"
      : request.state;
  const status =
    payout === null
      ? t(`state.${state}`)
      : payout.status === "paid"
        ? payout.bankLast4
          ? t("payout.paid", { account: maskedAccount(payout.bankLast4) })
          : t("payout.paidNoAccount")
        : t(`payout.${payout.status}`);
  return (
    <li className="flex items-baseline justify-between gap-3 rounded-card border border-border-subtle bg-surface p-3 text-body-sm font-sans">
      <span className="flex flex-col">
        <span className="font-semibold text-fg">
          {t(`kind.${request.direction}`)}{" "}
          {formatMinor(request.amountMinor, request.currency, locale)}
        </span>
        <span className="text-fg-muted">{formatShortDate(request.createdAt, locale)}</span>
      </span>
      <span className="max-w-[55%] text-right font-semibold text-fg">{status}</span>
    </li>
  );
}
