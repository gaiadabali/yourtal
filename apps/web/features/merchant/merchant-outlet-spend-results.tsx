import type { CounterOutletSpendResult } from "@yourtal/contracts/reward/partner-outlet";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import type { MerchantLocale } from "./merchant-device";
import type { MerchantCopy } from "./merchant-i18n";
import { formatMerchantMoney } from "./merchant-money";
import type { OutletSpendCopy } from "./merchant-outlet-spend-copy";
import type { OutletSpendFailure } from "./merchant-outlet-spend-state";

export interface OutletSpendFoundPanelProps {
  result: CounterOutletSpendResult;
  spend: OutletSpendCopy;
  copy: MerchantCopy;
  locale: MerchantLocale;
  onConfirm: () => void;
  onBack: () => void;
}

/**
 * The three funding lines of the spend: the member's cash, the business's uplift and the total to
 * take off the bill. The response carries nothing else about the member, so nothing else is shown.
 */
export function OutletSpendFoundPanel({
  result,
  spend,
  copy,
  locale,
  onConfirm,
  onBack,
}: OutletSpendFoundPanelProps) {
  const { funding } = result;
  const money = (minor: number) => formatMerchantMoney(minor, funding.currency, locale);
  return (
    <section
      aria-labelledby="merchant-outlet-spend-heading"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="merchant-outlet-spend-heading" className="text-2xl font-sans font-semibold text-fg">
          {spend.foundHeading}
        </h2>
        <p className="text-sm font-sans text-fg-muted">{spend.foundBody}</p>
      </div>
      <KeyValue
        layout="stacked"
        items={[
          { key: "outlet", label: spend.outletLabel, value: result.outletName },
          { key: "cash", label: spend.memberCashLabel, value: money(funding.memberCashMinor) },
          { key: "uplift", label: spend.upliftLabel, value: money(funding.businessUpliftMinor) },
          { key: "total", label: spend.totalLabel, value: money(funding.counterValueMinor) },
        ]}
      />
      <div className="flex gap-3">
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={onBack}
          className="h-14 flex-1 text-base"
        >
          {copy.backButton}
        </Button>
        <Button type="button" size="lg" onClick={onConfirm} className="h-14 flex-[2] text-base">
          {spend.confirmButton}
        </Button>
      </div>
    </section>
  );
}

export interface OutletSpendDonePanelProps {
  result: CounterOutletSpendResult;
  spend: OutletSpendCopy;
  locale: MerchantLocale;
  onNext: () => void;
}

export function OutletSpendDonePanel({ result, spend, locale, onNext }: OutletSpendDonePanelProps) {
  const { funding } = result;
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-success bg-success/10 p-4"
    >
      <Badge variant="success" className="w-fit text-sm">
        {spend.successHeading}
      </Badge>
      <p className="text-lg font-sans font-semibold text-fg">
        {spend.successBody(
          formatMerchantMoney(funding.counterValueMinor, funding.currency, locale),
        )}
      </p>
      <Button type="button" size="lg" onClick={onNext} className="h-14 text-base">
        {spend.newSpendButton}
      </Button>
    </div>
  );
}

export interface OutletSpendFailedPanelProps {
  failure: OutletSpendFailure;
  spend: OutletSpendCopy;
  copy: MerchantCopy;
  /** Present only where a retry of the same capture is safe. */
  onRetry: (() => void) | null;
  onNext: () => void;
}

/** Each refusal in plain words, in red; no connection in amber, and never styled like a success. */
export function OutletSpendFailedPanel({
  failure,
  spend,
  copy,
  onRetry,
  onNext,
}: OutletSpendFailedPanelProps) {
  if (failure === "offline") {
    return (
      <div
        role="alert"
        className="flex flex-col gap-3 rounded-lg border border-warning bg-warning/10 p-4"
      >
        <Badge variant="warning" className="w-fit text-sm">
          {copy.cantRedeemOfflineHeading}
        </Badge>
        <p className="text-sm font-sans text-fg">{copy.cantRedeemOfflineBody}</p>
        {onRetry ? (
          <Button type="button" size="lg" onClick={onRetry} className="h-14 text-base">
            {copy.tryAgainButton}
          </Button>
        ) : null}
      </div>
    );
  }
  const text = {
    not_found: spend.notFound,
    expired: spend.expired,
    already_used: spend.alreadyUsed,
    closed: spend.closed,
    insufficient_cash: spend.insufficientCash,
    network: spend.network,
  }[failure];
  return (
    <div
      role="alert"
      className="flex flex-col gap-3 rounded-lg border border-danger bg-danger/10 p-4"
    >
      <p className="text-lg font-sans font-semibold text-danger">{text.heading}</p>
      <p className="text-sm font-sans text-fg">{text.body}</p>
      {onRetry ? (
        <Button type="button" size="lg" onClick={onRetry} className="h-14 text-base">
          {copy.tryAgainButton}
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          size="lg"
          onClick={onNext}
          className="h-14 text-base"
        >
          {failure === "already_used" ? spend.newSpendButton : copy.tryAgainButton}
        </Button>
      )}
    </div>
  );
}
