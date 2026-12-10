"use client";

import { useState, type ReactNode } from "react";
import type { MerchantDevice } from "./merchant-device";
import { getMerchantCopy } from "./merchant-i18n";
import { getPickupCopy } from "./merchant-pickup-copy";
import {
  pickupFailureOf,
  type MerchantPickupStep,
  type PickupDraft,
} from "./merchant-pickup-state";
import {
  counterPickupCaptureAction,
  counterPickupLookupAction,
} from "./counter-redemption-actions";
import { MerchantConnectivityBanner } from "./merchant-connectivity-banner";
import { MerchantIdentifyPanel } from "./merchant-identify-panel";
import { PickupDonePanel, PickupFailedPanel, PickupFoundPanel } from "./merchant-pickup-panels";
import { useOnlineStatus } from "./use-online-status";

export interface MerchantPickupScreenProps {
  device: MerchantDevice;
  /** The counter's mode switch, shown while a code is waited for. */
  modeSwitch?: ReactNode;
}

/**
 * Reward pickup (WP3-T4): type or scan the code a member shows, see the item, hand it over,
 * confirm. The same rules as vouchers: nothing is "handed over" before the capture has answered,
 * and nothing is queued offline. A retry of a dropped capture reuses its idempotency key.
 */
export function MerchantPickupScreen({ device, modeSwitch }: MerchantPickupScreenProps) {
  const copy = getMerchantCopy(device.locale);
  const pickup = getPickupCopy(device.locale);
  const isOnline = useOnlineStatus();
  const [step, setStep] = useState<MerchantPickupStep>({ step: "identify" });

  const reset = () => setStep({ step: "identify" });

  async function resolve(raw: string) {
    const code = raw.trim();
    if (!code) return;
    setStep({ step: "looking_up" });
    const result = await counterPickupLookupAction(code);
    if (!result.ok) {
      setStep({ step: "failed", failure: pickupFailureOf(result.error), draft: null });
    } else if (result.data.state === "captured") {
      // Already handed over: say so rather than offering to do it again.
      setStep({ step: "failed", failure: "already_used", draft: null });
    } else {
      setStep({ step: "found", code, result: result.data, captureKey: crypto.randomUUID() });
    }
  }

  async function capture(draft: PickupDraft) {
    if (!isOnline) {
      setStep({ step: "failed", failure: "offline", draft });
      return;
    }
    setStep({ step: "processing", ...draft });
    const result = await counterPickupCaptureAction({
      code: draft.code,
      idempotencyKey: draft.captureKey,
    });
    if (result.ok) {
      setStep({ step: "done", result: result.data });
      return;
    }
    const failure = pickupFailureOf(result.error);
    // Only a dropped connection may be tried again with the same key; a refusal is final.
    setStep({ step: "failed", failure, draft: failure === "network" ? draft : null });
  }

  const retryOf = (draft: PickupDraft | null) => (draft ? () => void capture(draft) : null);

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
              manualCodeLabel: pickup.manualCodeLabel,
              manualCodeHelp: pickup.manualCodeHelp,
              manualCodePlaceholder: pickup.manualCodePlaceholder,
              lookUpButton: pickup.lookUpButton,
              scanHint: pickup.scanHint,
            }}
            onSubmitCode={(code) => void resolve(code)}
            // A scanned pickup code is the code itself; the server decides whether it is good.
            onScanDetect={(payload) => void resolve(payload)}
          />
        </>
      ) : null}
      {step.step === "looking_up" ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-border bg-surface p-6 text-center text-sm font-sans text-fg-muted"
        >
          {pickup.lookingUp}
        </div>
      ) : null}
      {step.step === "found" ? (
        <PickupFoundPanel
          result={step.result}
          pickup={pickup}
          copy={copy}
          onConfirm={() =>
            void capture({ code: step.code, result: step.result, captureKey: step.captureKey })
          }
          onBack={reset}
        />
      ) : null}
      {step.step === "processing" ? (
        <div
          role="status"
          aria-live="polite"
          className="rounded-lg border border-border bg-surface p-6 text-center text-sm font-sans text-fg-muted"
        >
          {pickup.processing}
        </div>
      ) : null}
      {step.step === "done" ? (
        <PickupDonePanel result={step.result} pickup={pickup} onNext={reset} />
      ) : null}
      {step.step === "failed" ? (
        <PickupFailedPanel
          failure={step.failure}
          pickup={pickup}
          copy={copy}
          onRetry={retryOf(step.draft)}
          onNext={reset}
        />
      ) : null}
    </main>
  );
}
