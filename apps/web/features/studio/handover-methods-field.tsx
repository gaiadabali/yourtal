"use client";

import { useId } from "react";
import { ChoiceCard } from "@yourtal/ui/choice-card";
import { HANDOVER_METHODS, type HandoverMethod } from "@yourtal/contracts/reward/handover-method";

export interface HandoverMethodsFieldProps {
  legend: string;
  /** One line under the legend; the caller words it for its own form. */
  hint?: string;
  labels: Readonly<Record<HandoverMethod, string>>;
  selected: readonly HandoverMethod[];
  onChange: (next: HandoverMethod[]) => void;
  disabled?: boolean | undefined;
  /** Shown when nothing is ticked and the form was submitted. */
  errorMessage?: string | undefined;
}

/** "How members receive it": one to three checkboxes, always kept in the contract's order. */
export function HandoverMethodsField({
  legend,
  hint,
  labels,
  selected,
  onChange,
  disabled,
  errorMessage,
}: HandoverMethodsFieldProps) {
  const hintId = useId();
  const toggle = (method: HandoverMethod, on: boolean) =>
    onChange(HANDOVER_METHODS.filter((m) => (m === method ? on : selected.includes(m))));

  return (
    <fieldset
      className="flex flex-col gap-2"
      aria-describedby={hint === undefined ? undefined : hintId}
    >
      <legend className="text-label font-sans text-fg">{legend}</legend>
      {hint === undefined ? null : (
        <p id={hintId} className="text-xs font-sans text-fg-muted">
          {hint}
        </p>
      )}
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        {HANDOVER_METHODS.map((method) => (
          <ChoiceCard
            key={method}
            type="checkbox"
            title={labels[method]}
            className="p-3"
            checked={selected.includes(method)}
            disabled={disabled}
            onChange={(event) => toggle(method, event.target.checked)}
          />
        ))}
      </div>
      {errorMessage === undefined ? null : (
        <p role="alert" className="text-xs font-sans text-danger">
          {errorMessage}
        </p>
      )}
    </fieldset>
  );
}
