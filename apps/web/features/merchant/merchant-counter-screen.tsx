"use client";

import { useState, type ReactNode } from "react";
import type { MerchantDevice } from "./merchant-device";
import { DEFAULT_COUNTER_MODE, type CounterMode } from "./merchant-counter-modes";
import { MerchantModeSwitch } from "./merchant-mode-switch";
import { MerchantOutletSpendPanel } from "./merchant-outlet-spend-panel";
import type { OutletSpendLogEntry } from "./merchant-outlet-spend-state";
import { MerchantPickupScreen } from "./merchant-pickup-screen";
import { MerchantRedemptionScreen } from "./merchant-redemption-screen";

export interface MerchantCounterScreenProps {
  device: MerchantDevice;
}

interface PanelProps {
  device: MerchantDevice;
  /** The mode switch, which each panel shows at the start of its own flow. */
  modeSwitch: ReactNode;
  /** Cash spends taken off a bill since the counter opened; kept here so a mode switch keeps them. */
  spendLog: readonly OutletSpendLogEntry[];
  onSpendCaptured: (entry: OutletSpendLogEntry) => void;
}

/** One panel per mode; a mode in `COUNTER_MODES` without an entry here is a type error. */
const PANELS: Record<CounterMode, (props: PanelProps) => ReactNode> = {
  vouchers: ({ device, modeSwitch, spendLog }) => (
    <MerchantRedemptionScreen device={device} modeSwitch={modeSwitch} spendLog={spendLog} />
  ),
  pickup: ({ device, modeSwitch }) => (
    <MerchantPickupScreen device={device} modeSwitch={modeSwitch} />
  ),
  cash_spend: ({ device, modeSwitch, spendLog, onSpendCaptured }) => (
    <MerchantOutletSpendPanel
      device={device}
      modeSwitch={modeSwitch}
      spendLog={spendLog}
      onSpendCaptured={onSpendCaptured}
    />
  ),
};

/** The counter: a mode switch over the voucher redemption, reward pickup and cash spend flows. */
export function MerchantCounterScreen({ device }: MerchantCounterScreenProps) {
  const [mode, setMode] = useState<CounterMode>(DEFAULT_COUNTER_MODE);
  const [spendLog, setSpendLog] = useState<OutletSpendLogEntry[]>([]);
  const onSpendCaptured = (entry: OutletSpendLogEntry) => setSpendLog((log) => [...log, entry]);
  const modeSwitch = <MerchantModeSwitch mode={mode} locale={device.locale} onChange={setMode} />;
  return <>{PANELS[mode]({ device, modeSwitch, spendLog, onSpendCaptured })}</>;
}
