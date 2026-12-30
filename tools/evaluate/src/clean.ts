import type { StopTimes } from '@kitnidoor/eta';

/** Faster than any city bus between two stops, so one of the two places must be wrong. */
const MAX_SPEED_MPS = 90 / 3.6;

export const hasWrongPlace = (stops: readonly { distanceM: number; plannedOffsetS: number }[]) =>
  stops.some(({ distanceM, plannedOffsetS }, index) => {
    const before = stops[index - 1];
    if (!before) return false;
    // Timetables are in whole minutes, so a planned time of 0 may be up to one minute.
    const seconds = Math.max(60, plannedOffsetS - before.plannedOffsetS);
    return distanceM - before.distanceM > seconds * MAX_SPEED_MPS;
  });

export type DropReason = 'fewStops' | 'wrongClock' | 'stopTimes';
const MAX_OFF_PLAN_MS = 90 * 60 * 1000;
const MIN_OBSERVED = 0.5;

interface Observed extends StopTimes {
  plannedMs: number;
}

/** Applies the cleaning rules of docs/eta-protocol.md to one trip. */
export function cleanTimes(rows: readonly Observed[]): {
  times: StopTimes[];
  reason: 'fewStops' | 'wrongClock' | null;
  droppedTimes: number;
} {
  let latestMs = -Infinity;
  let droppedTimes = 0;
  let isWrongClock = false;
  const times = rows.map(({ plannedMs, arrivedMs, departedMs }): StopTimes => {
    if (arrivedMs === null && departedMs === null) return { arrivedMs, departedMs };
    const seen = arrivedMs ?? departedMs ?? 0;
    if (Math.abs(seen - plannedMs) > MAX_OFF_PLAN_MS) isWrongClock = true;
    const isBackwards = arrivedMs !== null && departedMs !== null && departedMs < arrivedMs;
    if (seen < latestMs || isBackwards) {
      droppedTimes += 1;
      return { arrivedMs: null, departedMs: null };
    }
    latestMs = departedMs ?? seen;
    return { arrivedMs, departedMs };
  });
  const observed = times.filter(({ arrivedMs }) => arrivedMs !== null).length;
  const reason = isWrongClock
    ? 'wrongClock'
    : observed < rows.length * MIN_OBSERVED
      ? 'fewStops'
      : null;
  return { times, reason, droppedTimes };
}
