"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { CashPoolLedger } from "@yourtal/contracts/reward/cash-pool";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { formatCashAmount } from "@yourtal/ui/money-amount";
import { StatusBadge } from "@yourtal/ui/status-badge";
import { getCashPoolLedgerLive, payBasketDepositLive } from "./campaign-basket-actions";
import { toMinor } from "./campaign-basket-form";

export interface CampaignBasketDepositProps {
  businessId: string;
  campaignId: string;
  disabled?: boolean;
  /** A ledger already in hand (the rendered lab page): shown without reading it first. */
  initialLedger?: CashPoolLedger;
}

/** A long campaign pays out per viewer; the list shows the latest only, the totals above are exact. */
const MAX_EVENTS = 20;

type State =
  | { status: "loading" | "loadFailed" }
  | { status: "ready"; ledger: CashPoolLedger; payState: "idle" | "paying" | "failed" };

/**
 * docs/16 AA2: the cash pool's deposit and its reconciliation. The deposit goes through the
 * simulated payment rail, then every movement is a row: deposit = paid out + refunded + still held.
 */
export function CampaignBasketDeposit({
  businessId,
  campaignId,
  disabled,
  initialLedger,
}: CampaignBasketDepositProps) {
  const t = useTranslations("studio.campaignBuilder.basket.ledger");
  const locale = useLocale();
  const [upliftText, setUpliftText] = useState("");
  const [state, setState] = useState<State>(
    initialLedger
      ? { status: "ready", ledger: initialLedger, payState: "idle" }
      : { status: "loading" },
  );

  useEffect(() => {
    if (initialLedger) return;
    let live = true;
    getCashPoolLedgerLive(businessId, campaignId).then(
      (result) => {
        if (live)
          setState(
            result.ok
              ? { status: "ready", ledger: result.value, payState: "idle" }
              : { status: "loadFailed" },
          );
      },
      () => {
        if (live) setState({ status: "loadFailed" });
      },
    );
    return () => {
      live = false;
    };
    // `initialLedger` only seeds the first render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [businessId, campaignId]);

  if (state.status !== "ready") {
    return <p className="text-xs font-sans text-fg-muted">{t(state.status)}</p>;
  }
  const { ledger, payState } = state;
  const money = (amountMinor: number) => (
    <span className="text-numeric">{formatCashAmount(amountMinor, ledger.currency, locale)}</span>
  );

  // WP2 (AA4): the uplift line, only while the API says partner outlets are on and none is set aside yet.
  const uplift = ledger.uplift;
  const upliftOpen = uplift?.enabled === true && uplift.depositMinor === 0 && !ledger.settled;
  const upliftMinor = upliftOpen ? toMinor(upliftText, ledger.currency) : NaN;
  const upliftAmount =
    Number.isSafeInteger(upliftMinor) && upliftMinor > 0 ? upliftMinor : undefined;
  const upliftBad = upliftText.trim() !== "" && upliftAmount === undefined;

  async function pay() {
    if (upliftBad) return;
    setState({ status: "ready", ledger, payState: "paying" });
    const result = await payBasketDepositLive(businessId, campaignId, upliftAmount).catch(
      () => null,
    );
    setState(
      result?.ok
        ? { status: "ready", ledger: result.value, payState: "idle" }
        : { status: "ready", ledger, payState: "failed" },
    );
  }

  const paid = ledger.depositState === "paid";
  const rows: readonly [string, React.ReactNode][] = [
    [t("rows.deposit"), money(ledger.depositMinor)],
    [t("rows.payouts"), money(ledger.paidOutMinor)],
    [t("rows.refund"), ledger.settled ? money(ledger.refundedMinor) : t("refundPending")],
    [t("rows.held"), money(ledger.heldMinor)],
  ];
  const upliftRows: readonly [string, React.ReactNode][] =
    uplift?.enabled === true && uplift.depositMinor > 0
      ? [
          [t("rows.upliftDeposit"), money(uplift.depositMinor)],
          [t("rows.upliftSpent"), money(uplift.spentMinor)],
          [
            t("rows.upliftRefund"),
            ledger.settled ? money(uplift.refundedMinor) : t("refundPending"),
          ],
          [t("rows.upliftHeld"), money(uplift.heldMinor)],
        ]
      : [];
  const events = [...ledger.events].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MAX_EVENTS);

  return (
    <section
      aria-labelledby={`basket-ledger-${campaignId}`}
      className="flex flex-col gap-3 rounded-md border border-border-subtle p-3"
    >
      <h4 id={`basket-ledger-${campaignId}`} className="text-label font-sans font-semibold text-fg">
        {t("heading")}
      </h4>
      <div className="flex flex-wrap items-center gap-2 text-xs font-sans">
        <span className="text-fg-muted">{t("status")}</span>
        <StatusBadge status={paid ? "success" : "warning"}>
          {paid ? t("paid") : t("unpaid")}
        </StatusBadge>
        <span className="text-fg-muted">{t("simulated")}</span>
      </div>
      {paid ? null : <p className="text-xs font-sans text-fg-muted">{t("unpaidNote")}</p>}
      {upliftOpen ? (
        <div className="flex max-w-xs flex-col gap-1">
          <Input
            label={t("upliftLabel", { currency: ledger.currency })}
            inputMode="decimal"
            value={upliftText}
            disabled={disabled || payState === "paying"}
            onChange={(event) => setUpliftText(event.target.value)}
            {...(upliftBad ? { errorMessage: t("upliftInvalid") } : {})}
          />
          <p className="text-xs font-sans text-fg-muted">{t("upliftNote")}</p>
        </div>
      ) : null}
      {paid && upliftAmount === undefined ? null : (
        <Button
          type="button"
          size="sm"
          className="w-fit"
          disabled={disabled || upliftBad}
          loading={payState === "paying"}
          onClick={() => void pay()}
        >
          {paid ? t("payUplift") : t("pay")}
        </Button>
      )}
      {payState === "failed" ? (
        <p role="alert" className="text-xs font-sans text-danger">
          {t("payFailed")}
        </p>
      ) : null}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs font-sans">
        {[...rows, ...upliftRows].map(([label, value]) => (
          <div key={label} className="col-span-2 grid grid-cols-subgrid">
            <dt className="text-fg-muted">{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap items-center gap-2 text-xs font-sans">
        <StatusBadge status={ledger.reconciled ? "success" : "danger"}>
          {ledger.reconciled ? t("reconciled") : t("notReconciled")}
        </StatusBadge>
        <span className="text-fg-muted">{t("reconciledNote")}</span>
      </div>
      <p className="text-xs font-sans text-fg-muted">
        {t(ledger.settled ? "settledNote" : "refundNote")}
      </p>
      {events.length === 0 ? null : (
        <details className="text-xs font-sans">
          <summary className="w-fit cursor-pointer font-semibold text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus">
            {t("events")}
          </summary>
          <ul className="mt-2 flex flex-col gap-1">
            {events.map((event, index) => (
              <li key={`${event.at}-${String(index)}`} className="flex flex-wrap gap-x-2">
                <span className="font-semibold text-fg">{t(`event.${event.kind}`)}</span>
                {money(event.amountMinor)}
                {event.railRef ? (
                  <span className="text-fg-muted">{t("reference", { ref: event.railRef })}</span>
                ) : null}
                <span className="text-fg-muted">
                  {new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(
                    new Date(event.at),
                  )}
                </span>
              </li>
            ))}
          </ul>
          {ledger.events.length > MAX_EVENTS ? (
            <p className="mt-1 text-fg-muted">
              {t("eventsCapped", { shown: MAX_EVENTS, total: ledger.events.length })}
            </p>
          ) : null}
        </details>
      )}
    </section>
  );
}
