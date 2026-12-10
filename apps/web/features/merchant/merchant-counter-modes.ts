/**
 * What a counter can do. The mode switch is built from this list, so a new mode is one entry
 * here, its `modes.<id>` label in the `merchant` catalogue (both locales) and one panel in
 * `merchant-counter-screen.tsx`.
 */
export const COUNTER_MODES = ["vouchers", "pickup", "cash_spend"] as const;
export type CounterMode = (typeof COUNTER_MODES)[number];

export const DEFAULT_COUNTER_MODE: CounterMode = "vouchers";
