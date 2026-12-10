"use client";

import { useState, type ReactNode } from "react";
import type { MerchantDevice } from "./merchant-device";
import { DEFAULT_COUNTER_MODE, type CounterMode } from "./merchant-counter-modes";
import { MerchantModeSwitch } from "./merchant-mode-switch";
import { MerchantPickupScreen } from "./merchant-pickup-screen";
import { MerchantRedemptionScreen } from "./merchant-redemption-screen";

export interface MerchantCounterScreenProps {
  device: MerchantDevice;
}

interface PanelProps {
  device: MerchantDevice;
  /** The mode switch, which each panel shows at the start of its own flow. */
  modeSwitch: ReactNode;
}

/** One panel per mode; a mode in `COUNTER_MODES` without an entry here is a type error. */
const PANELS: Record<CounterMode, (props: PanelProps) => ReactNode> = {
  vouchers: ({ device, modeSwitch }) => (
    <MerchantRedemptionScreen device={device} modeSwitch={modeSwitch} />
  ),
  pickup: ({ device, modeSwitch }) => (
    <MerchantPickupScreen device={device} modeSwitch={modeSwitch} />
  ),
};

/** The counter: a mode switch over the voucher redemption flow and the reward pickup flow. */
export function MerchantCounterScreen({ device }: MerchantCounterScreenProps) {
  const [mode, setMode] = useState<CounterMode>(DEFAULT_COUNTER_MODE);
  const modeSwitch = <MerchantModeSwitch mode={mode} locale={device.locale} onChange={setMode} />;
  return <>{PANELS[mode]({ device, modeSwitch })}</>;
}
