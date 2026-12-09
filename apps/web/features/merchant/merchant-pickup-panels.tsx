import type { CounterPickupResult } from "@yourtal/contracts/reward/holding-handover";
import { Badge } from "@yourtal/ui/badge";
import { Button } from "@yourtal/ui/button";
import { KeyValue } from "@yourtal/ui/key-value";
import type { MerchantCopy } from "./merchant-i18n";
import type { PickupCopy } from "./merchant-pickup-copy";
import type { PickupFailure } from "./merchant-pickup-state";

export interface PickupFoundPanelProps {
  result: CounterPickupResult;
  pickup: PickupCopy;
  copy: MerchantCopy;
  onConfirm: () => void;
  onBack: () => void;
}

/**
 * What the counter is told about a pickup code: the item, how many, and the avatar's name.
 * Nothing else about the member is on the response, so nothing else can be on this screen.
 */
export function PickupFoundPanel({
  result,
  pickup,
  copy,
  onConfirm,
  onBack,
}: PickupFoundPanelProps) {
  return (
    <section
      aria-labelledby="merchant-pickup-heading"
      className="flex flex-col gap-4 rounded-lg border border-border bg-surface p-4"
    >
      <div className="flex flex-col gap-1">
        <h2 id="merchant-pickup-heading" className="text-2xl font-sans font-semibold text-fg">
          {pickup.foundHeading}
        </h2>
        <p className="text-sm font-sans text-fg-muted">{pickup.foundBody}</p>
      </div>
      <KeyValue
        layout="stacked"
        items={[
          { key: "item", label: pickup.itemLabel, value: result.itemTitle },
          { key: "quantity", label: pickup.quantityLabel, value: result.quantity },
          { key: "avatar", label: pickup.avatarLabel, value: result.avatarName },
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
          {pickup.confirmButton}
        </Button>
      </div>
    </section>
  );
}

export interface PickupDonePanelProps {
  result: CounterPickupResult;
  pickup: PickupCopy;
  onNext: () => void;
}

export function PickupDonePanel({ result, pickup, onNext }: PickupDonePanelProps) {
  return (
    <div
      role="status"
      className="flex flex-col gap-3 rounded-lg border border-success bg-success/10 p-4"
    >
      <Badge variant="success" className="w-fit text-sm">
        {pickup.successHeading}
      </Badge>
      <p className="text-lg font-sans font-semibold text-fg">
        {result.itemTitle}
        {result.quantity > 1 ? ` × ${String(result.quantity)}` : ""}
      </p>
      <Button type="button" size="lg" onClick={onNext} className="h-14 text-base">
        {pickup.newPickupButton}
      </Button>
    </div>
  );
}

export interface PickupFailedPanelProps {
  failure: PickupFailure;
  pickup: PickupCopy;
  copy: MerchantCopy;
  /** Present only where a retry of the same capture is safe. */
  onRetry: (() => void) | null;
  onNext: () => void;
}

/** Each refusal in plain words, in red; no connection in amber, and never styled like a success. */
export function PickupFailedPanel({
  failure,
  pickup,
  copy,
  onRetry,
  onNext,
}: PickupFailedPanelProps) {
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
    not_found: pickup.notFound,
    expired: pickup.expired,
    already_used: pickup.alreadyUsed,
    feature_off: pickup.featureOff,
    network: pickup.network,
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
          {failure === "already_used" ? pickup.newPickupButton : copy.tryAgainButton}
        </Button>
      )}
    </div>
  );
}
