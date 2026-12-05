/** The ledger's four trust tiers (F12): anything outside 0-3 is clamped, never rejected. */
export function clampTrustTier(trustTier: number): 0 | 1 | 2 | 3 {
  if (trustTier >= 3) return 3;
  if (trustTier <= 0) return 0;
  return trustTier === 1 ? 1 : 2;
}
