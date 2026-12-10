/** The most one AUD dollar can be worth at an outlet, in cents: the dollar plus the uplift on it. */
export function worthMinor(upliftBps: number): number {
  return 100 + Math.floor((100 * Math.min(Math.max(0, upliftBps), 10_000)) / 10_000);
}

/** "AUD $1.50": the amount a dollar is worth up to, for the "AUD $1 worth up to" line. */
export function worthAmount(upliftBps: number): string {
  return `AUD $${(worthMinor(upliftBps) / 100).toFixed(2)}`;
}

/** Basis points as the percentage an owner types (5000 is 50). */
export function percentFromBps(bps: number): string {
  return String(bps / 100);
}

/** What the owner typed, as basis points: a whole or half-point percentage from 0 to 100, else null. */
export function bpsFromPercent(text: string): number | null {
  const value = Number(text.trim());
  if (text.trim() === "" || !Number.isFinite(value) || value < 0 || value > 100) return null;
  const bps = Math.round(value * 100);
  return Number.isInteger(bps) ? bps : null;
}
