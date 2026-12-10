"use client";

import { SegmentedControl } from "@yourtal/ui/segmented-control";
import type { MerchantLocale } from "./merchant-device";
import { COUNTER_MODES, type CounterMode } from "./merchant-counter-modes";
import { getMerchantTranslator } from "./merchant-i18n";

export interface MerchantModeSwitchProps {
  mode: CounterMode;
  locale: MerchantLocale;
  onChange: (mode: CounterMode) => void;
}

/** Picks what the counter is doing. Shown at the start of each flow, never mid-transaction. */
export function MerchantModeSwitch({ mode, locale, onChange }: MerchantModeSwitchProps) {
  const t = getMerchantTranslator(locale);
  return (
    <SegmentedControl
      label={t("modes.label")}
      className="flex w-full"
      options={COUNTER_MODES.map((id) => ({ value: id, label: t(`modes.${id}`) }))}
      value={mode}
      onChange={onChange}
    />
  );
}
