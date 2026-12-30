export const LIVE_MAX_AGE_S = 60;
export const STALE_MAX_AGE_S = 180;

export type Freshness = 'live' | 'stale' | 'lost';

/** Old positions must never look live, so every screen uses this one rule (SPEC F4.4). */
export function freshnessOf(ageS: number): Freshness {
  if (ageS <= LIVE_MAX_AGE_S) return 'live';
  if (ageS <= STALE_MAX_AGE_S) return 'stale';
  return 'lost';
}
