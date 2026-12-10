"use client";

import { useState, type ReactNode } from "react";
import type { MerchantDevice } from "./merchant-device";
import { getMerchantCopy } from "./merchant-i18n";
import { getOutletSpendCopy } from "./merchant-outlet-spend-copy";
import {
  failureOfClosedState,
  outletSpendFailureOf,
  type MerchantOutletSpendStep,
  type OutletSpendDraft,
  type OutletSpendLogEntry,
} from "./merchant-outlet-spend-state";
import {
  counterOutletSpendCaptureAction,
  counterOutletSpendLookupAction,
} from "./counter-redemption-actions";
import { MerchantConnectivityBanner } from "./merchant-connectivity-banner";
import { MerchantIdentifyPanel } from "./merchant-identify-panel";
import {
  OutletSpendDonePanel,
  OutletSpendFailedPanel,
  OutletSpendFoundPanel,
} from "./merchant-outlet-spend-results";
import { MerchantTodayLogPanel } from "./merchant-today-log-panel";
import { useOnlineStatus } from "./use-online-status";

export interface MerchantOutletSpendPanelProps {
  device: MerchantDevice;
  /** The counter's mode switch, shown while a code is waited for. */
  modeSwitch?: ReactNode;
  /** Spends taken off a bill on this counter since it opened (the API has no list of them). */
  spendLog: readonly OutletSpendLogEntry[];
  onSpendCaptured: (entry: OutletSpendLogEntry) => void;
}

/**
 * Cash spend at a partner outlet (WP2-T3): type or scan the code a member shows, see their cash,
 * the business's uplift and the total to take off the bill, then confirm once. The same rules as
 * vouchers and pickups: nothing is "recorded" before the capture has answered, nothing is queued
 * offline, and a retry of a dropped capture reuses its idempotency key.
 */
export function MerchantOutletSpendPanel({
  device,
  modeSwitch,
  spendLog,
  onSpendCaptured,
}: MerchantOutletSpendPanelProps) {
  const copy = getMerchantCopy(device.locale);
  const spend = getOutletSpendCopy(device.locale);
  const isOnline = useOnlineStatus();
  const [step, setStep] = useState<MerchantOutletSpendStep>({ step: "identify" });

  const reset = () => setStep({ step: "identify" });

  async function resolve(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setStep({ step: "looking_up" });
    const result = await counterOutletSpendLookupAction(code);
    if (!result.ok) {
      setStep({ step: "failed", failure: outletSpendFailureOf(result.error), draft: null });
      return;
    }
    // Already taken off a bill (or closed): say so rather than offering to do it again.
    const closed = failureOfClosedState(result.data.state);
    if (closed) setStep({ step: "failed", failure: closed, draft: null });
    else setStep({ step: "found", code, result: result.data, captureKey: crypto.randomUUID() });
  }

  async function capture(draft: OutletSpendDraft) {
    if (!isOnline) {
      setStep({ step: "failed", failure: "offline", draft });
      return;
    }
    setStep({ step: "processing", ...draft });
    const result = await counterOutletSpendCaptureAction({
      code: draft.code,
      idempotencyKey: draft.captureKey,
    });
    if (result.ok) {
      const { funding, spendId, outletName } = result.data;
      onSpendCaptured({
        spendId,
        outletName,
        currency: funding.currency,
        counterValueMinor: funding.counterValueMinor,
        capturedAt: new Date().toISOString(),
      });
      setStep({ step: "done", result: result.data });
      return;
    }
    const failure = outletSpendFailureOf(result.error);
    // Only a dropped connection may be tried again with the same key; a refusal is final.
    setStep({ step: "failed", failure, draft: failure === "network" ? draft : null });
  }

  const retryOf = (draft: OutletSpendDraft | null) => (draft ? () => void capture(draft) : null);
  const status = (text: string) => (
    <div
      role="status"
      aria-live="polite"
      className="rounded-lg border border-border bg-surface p-6 text-center text-sm font-sans text-fg-muted"
    >
      {text}
    </div>
  );

  return (
    <main className="mx-auto flex w-full max-w-xl flex-col gap-4 p-4 pb-24">
      <header className="flex flex-col gap-1">
        <h1 className="text-2xl font-sans font-semibold text-fg">{copy.portalHeading}</h1>
        <p className="text-sm font-sans text-fg-muted">
          {device.locationName ?? `${copy.deviceBadgePrefix}: ${device.id.slice(0, 8)}`}
        </p>
      </header>
      <MerchantConnectivityBanner isOnline={isOnline} copy={copy} />
      {step.step === "identify" ? (
        <>
          {modeSwitch}
          <MerchantIdentifyPanel
            copy={{
              ...copy,
              manualCodeLabel: spend.manualCodeLabel,
              manualCodeHelp: spend.manualCodeHelp,
              manualCodePlaceholder: spend.manualCodePlaceholder,
              lookUpButton: spend.lookUpButton,
              scanHint: spend.scanHint,
            }}
            onSubmitCode={(code) => void resolve(code)}
            // A scanned spend code is the code itself; the server decides whether it is good.
            onScanDetect={(payload) => void resolve(payload)}
          />
        </>
      ) : null}
      {step.step === "looking_up" ? status(spend.lookingUp) : null}
      {step.step === "found" ? (
        <OutletSpendFoundPanel
          result={step.result}
          spend={spend}
          copy={copy}
          locale={device.locale}
          onConfirm={() =>
            void capture({ code: step.code, result: step.result, captureKey: step.captureKey })
          }
          onBack={reset}
        />
      ) : null}
      {step.step === "processing" ? status(spend.processing) : null}
      {step.step === "done" ? (
        <OutletSpendDonePanel
          result={step.result}
          spend={spend}
          locale={device.locale}
          onNext={reset}
        />
      ) : null}
      {step.step === "failed" ? (
        <OutletSpendFailedPanel
          failure={step.failure}
          spend={spend}
          copy={copy}
          onRetry={retryOf(step.draft)}
          onNext={reset}
        />
      ) : null}
      <MerchantTodayLogPanel
        entries={[]}
        spends={spendLog}
        locale={device.locale}
        currency={device.currency}
        region={device.region}
        copy={copy}
      />
    </main>
  );
}
