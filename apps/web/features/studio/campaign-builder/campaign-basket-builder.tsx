"use client";

import { useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  MAX_BASKET_LINES,
  cashRefundableMinor,
  cashViewersLeft,
  type RewardBasket,
} from "@yourtal/contracts/reward/reward-basket";
import { Button } from "@yourtal/ui/button";
import { Input } from "@yourtal/ui/input";
import { formatCashAmount } from "@yourtal/ui/money-amount";
import type { CashAmount } from "@/features/campaign/campaign-reward-cash";
import { Switch } from "@yourtal/ui/switch";
import { useRegion } from "@/features/region/use-region";
import {
  getRewardBasketLive,
  listOpenCompetitionsLive,
  setRewardBasketLive,
  type OpenCompetitionOption,
} from "./campaign-basket-actions";
import {
  basketToDrafts,
  draftsToRequest,
  emptyLine,
  nextLineNo,
  toMinor,
  type BasketCashDraft,
  type BasketFormProblem,
  type BasketLineDraft,
} from "./campaign-basket-form";
import { CampaignBasketDeposit } from "./campaign-basket-deposit";
import { CampaignBasketLineFields } from "./campaign-basket-line-fields";

export interface CampaignBasketBuilderProps {
  businessId: string;
  campaignId: string;
  disabled?: boolean;
  /** Told the cash per viewer as it is typed (null when off or not an amount), for the entry preview. */
  onCashChange?: (cash: CashAmount | null) => void;
}

type SaveState =
  | { status: "loading" | "idle" | "saving" | "saved" | "loadFailed" }
  | { status: "problem"; problem: BasketFormProblem }
  | { status: "refused"; message: string };

const REFUSALS = [
  "campaign_not_draft",
  "cash_sim_disabled",
  "cash_currency_mismatch",
  "competition_not_found",
  "competition_not_open",
] as const;

/**
 * docs/16 X: the reward basket beside the points reward. Non-cash lines
 * always; the cash pool only when the API says the simulation is on.
 */
export function CampaignBasketBuilder({
  businessId,
  campaignId,
  disabled,
  onCashChange,
}: CampaignBasketBuilderProps) {
  const t = useTranslations("studio");
  const locale = useLocale();
  const { currency } = useRegion();
  const [basket, setBasket] = useState<RewardBasket | null>(null);
  const [cash, setCash] = useState<BasketCashDraft>({
    on: false,
    deposit: "",
    perViewer: "",
    thresholdCorrect: "",
  });
  const [lines, setLines] = useState<BasketLineDraft[]>([]);
  const [state, setState] = useState<SaveState>({ status: "loading" });
  const [competitions, setCompetitions] = useState<readonly OpenCompetitionOption[]>([]);

  function load(next: RewardBasket) {
    const drafts = basketToDrafts(next);
    setBasket(next);
    setCash(drafts.cash);
    setLines(drafts.lines);
  }

  useEffect(() => {
    let live = true;
    getRewardBasketLive(businessId, campaignId).then(
      (result) => {
        if (!live) return;
        if (result.ok) load(result.value);
        setState({ status: result.ok ? "idle" : "loadFailed" });
      },
      () => {
        if (live) setState({ status: "loadFailed" });
      },
    );
    return () => {
      live = false;
    };
  }, [businessId, campaignId]);

  // The picker for competition-entry lines. A failed read leaves it empty; the API still checks.
  useEffect(() => {
    let live = true;
    listOpenCompetitionsLive(businessId).then(
      (result) => {
        if (live && result.ok) setCompetitions(result.value);
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, [businessId]);

  const cashAvailable = basket?.cashAvailable === true;
  const perViewerMinor = cashAvailable && cash.on ? toMinor(cash.perViewer, currency) : NaN;
  const viewerCash =
    Number.isSafeInteger(perViewerMinor) && perViewerMinor > 0 ? perViewerMinor : null;
  useEffect(() => {
    onCashChange?.(viewerCash === null ? null : { amountMinor: viewerCash, currency });
  }, [viewerCash, currency, onCashChange]);

  if (state.status === "loading" || state.status === "loadFailed") {
    return (
      <p className="text-xs font-sans text-fg-muted">
        {t(`campaignBuilder.basket.${state.status}`)}
      </p>
    );
  }

  const touched = () => setState({ status: "idle" });
  const busy = disabled || state.status === "saving";
  const addNo = nextLineNo(lines);
  const pool = basket?.cash ?? null;
  const cashText = (minor: number) =>
    pool ? (
      <span className="text-numeric">{formatCashAmount(minor, pool.currency, locale)}</span>
    ) : null;
  const lineError = (lineNo: number) =>
    state.status === "problem" && state.problem.at === "line" && state.problem.lineNo === lineNo
      ? t("campaignBuilder.basket.invalidLine")
      : undefined;

  async function save() {
    const request = draftsToRequest(cash, lines, currency);
    if (!request.ok) {
      setState({ status: "problem", problem: request.problem });
      return;
    }
    setState({ status: "saving" });
    const result = await setRewardBasketLive(businessId, campaignId, request.body).catch(
      (error: unknown) => ({
        ok: false as const,
        message: error instanceof Error ? error.message : String(error),
        code: undefined,
      }),
    );
    if (result.ok) {
      load(result.value);
      setState({ status: "saved" });
      return;
    }
    const code = REFUSALS.find((c) => c === result.code);
    setState({
      status: "refused",
      message: code ? t(`campaignBuilder.basket.refused.${code}`, { currency }) : result.message,
    });
  }

  return (
    <section
      aria-labelledby="campaign-basket"
      className="flex flex-col gap-4 border-t border-border-subtle pt-4"
    >
      <div className="flex flex-col gap-1">
        <h3 id="campaign-basket" className="text-body font-sans font-semibold text-fg">
          {t("campaignBuilder.basket.heading")}
        </h3>
        <p className="text-xs font-sans text-fg-muted">{t("campaignBuilder.basket.intro")}</p>
      </div>

      {lines.map((line, index) => (
        <CampaignBasketLineFields
          key={line.lineNo}
          line={line}
          index={index}
          disabled={busy}
          competitions={competitions}
          handoversAvailable={basket?.handoversAvailable === true}
          {...(lineError(line.lineNo) ? { errorMessage: lineError(line.lineNo) } : {})}
          onChange={(next) => {
            touched();
            setLines(lines.map((l) => (l.lineNo === next.lineNo ? next : l)));
          }}
          onRemove={() => {
            touched();
            setLines(lines.filter((l) => l.lineNo !== line.lineNo));
          }}
        />
      ))}
      {addNo === null ? (
        <p className="text-xs font-sans text-fg-muted">
          {t("campaignBuilder.basket.lineLimit", { max: MAX_BASKET_LINES })}
        </p>
      ) : (
        <Button
          type="button"
          size="sm"
          variant="secondary"
          className="w-fit"
          disabled={busy}
          onClick={() => {
            touched();
            setLines([...lines, emptyLine(addNo)]);
          }}
        >
          {t("campaignBuilder.basket.addLine")}
        </Button>
      )}

      {basket?.cashAvailable ? (
        <fieldset className="flex flex-col gap-3 rounded-md border border-border-subtle p-3">
          <legend className="px-1 text-label font-sans font-semibold text-fg">
            {t("campaignBuilder.basket.cashHeading")}
          </legend>
          <p className="text-xs font-sans text-fg-muted">{t("campaignBuilder.basket.cashNote")}</p>
          <Switch
            label={t("campaignBuilder.basket.cashToggle")}
            checked={cash.on}
            disabled={busy}
            onCheckedChange={(on) => {
              touched();
              setCash({ ...cash, on });
            }}
          />
          {cash.on ? (
            <div className="grid gap-3 sm:grid-cols-3">
              <Input
                label={t("campaignBuilder.basket.depositLabel", { currency })}
                inputMode="decimal"
                value={cash.deposit}
                disabled={busy}
                onChange={(event) => setCash({ ...cash, deposit: event.target.value })}
                {...(state.status === "problem" && state.problem.at === "cash"
                  ? { errorMessage: t("campaignBuilder.basket.invalidCash") }
                  : {})}
              />
              <Input
                label={t("campaignBuilder.basket.perViewerLabel", { currency })}
                inputMode="decimal"
                value={cash.perViewer}
                disabled={busy}
                onChange={(event) => setCash({ ...cash, perViewer: event.target.value })}
              />
              <Input
                label={t("campaignBuilder.basket.thresholdLabel")}
                type="number"
                min={0}
                max={10}
                value={cash.thresholdCorrect}
                disabled={busy}
                onChange={(event) => setCash({ ...cash, thresholdCorrect: event.target.value })}
              />
            </div>
          ) : null}
          {cash.on && viewerCash !== null ? (
            <p className="text-xs font-sans font-semibold text-fg">
              {t("campaignBuilder.basket.viewersEarn", {
                amount: formatCashAmount(viewerCash, currency, locale),
              })}
            </p>
          ) : null}
          {pool ? (
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1 text-xs font-sans">
              <dt className="text-fg-muted">{t("campaignBuilder.basket.deposit")}</dt>
              <dd>{cashText(pool.depositMinor)}</dd>
              <dt className="text-fg-muted">{t("campaignBuilder.basket.paid")}</dt>
              <dd>{cashText(pool.paidMinor)}</dd>
              <dt className="text-fg-muted">{t("campaignBuilder.basket.refundable")}</dt>
              <dd>{cashText(cashRefundableMinor(pool))}</dd>
              <dt className="text-fg-muted">{t("campaignBuilder.basket.viewersLeftLabel")}</dt>
              <dd>{new Intl.NumberFormat(locale).format(cashViewersLeft(pool))}</dd>
            </dl>
          ) : null}
          {pool ? (
            <CampaignBasketDeposit
              key={`${String(pool.depositMinor)}-${String(pool.paidMinor)}`}
              businessId={businessId}
              campaignId={campaignId}
              {...(disabled === undefined ? {} : { disabled })}
            />
          ) : null}
        </fieldset>
      ) : null}

      {state.status === "refused" ? (
        <p role="alert" className="text-xs font-sans text-danger">
          {state.message}
        </p>
      ) : null}
      {state.status === "saved" ? (
        <p role="status" className="text-xs font-sans text-fg-muted">
          {t("campaignBuilder.basket.saved")}
        </p>
      ) : null}
      <Button type="button" size="sm" className="w-fit" disabled={busy} onClick={() => void save()}>
        {t("campaignBuilder.basket.save")}
      </Button>
    </section>
  );
}
