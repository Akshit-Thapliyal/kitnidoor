import {
  offsetFromLineM,
  placesOnLine,
  type Line,
  type PlaceOnLine,
  type Position,
} from './line.ts';

export const MAX_STOP_OFFSET_M = 75;
/** Two stops closer than this along the road are treated as the same place. */
const MIN_STOP_GAP_M = 5;
/**
 * On a road used in both directions, a stop fits the way out and the way back equally well. Then the
 * first pass wins. Without this margin, rounding in the last digit would decide.
 */
const SAME_COST_M2 = 0.1;

export type StopPlacement =
  | { ok: true; distancesM: number[] }
  | { ok: false; index: number; problem: 'too_far'; offsetM: number }
  | { ok: false; index: number; problem: 'out_of_order' };

interface Option extends PlaceOnLine {
  /** The lowest total cost of placing every stop up to and including this one. */
  cost: number;
  previous: Option | null;
}

/**
 * Finds how far along the line each stop is, given that the bus visits them in this order.
 *
 * The nearest point alone is not enough. On a loop, the last stop is also the nearest point to the
 * start. So this considers every pass near each stop and picks the increasing sequence that is
 * closest to the line overall.
 */
export function placeStops(line: Line, stops: readonly Position[]): StopPlacement {
  let previousOptions: Option[] = [];
  for (const [index, stop] of stops.entries()) {
    const places = placesOnLine(line, stop, MAX_STOP_OFFSET_M);
    if (places.length === 0) {
      return { ok: false, index, problem: 'too_far', offsetM: offsetFromLineM(line, stop) };
    }
    const options: Option[] = [];
    for (const place of places) {
      const ownCost = place.offsetM ** 2;
      if (index === 0) {
        options.push({ ...place, cost: ownCost, previous: null });
        continue;
      }
      let best: Option | null = null;
      for (const option of previousOptions) {
        const isAhead = option.distanceM + MIN_STOP_GAP_M <= place.distanceM;
        if (isAhead && (!best || option.cost < best.cost - SAME_COST_M2)) best = option;
      }
      if (best) options.push({ ...place, cost: best.cost + ownCost, previous: best });
    }
    if (options.length === 0) return { ok: false, index, problem: 'out_of_order' };
    previousOptions = options;
  }

  let last = previousOptions[0] ?? null;
  for (const option of previousOptions)
    if (last && option.cost < last.cost - SAME_COST_M2) last = option;
  const distancesM: number[] = [];
  for (let option = last; option; option = option.previous) distancesM.unshift(option.distanceM);
  return { ok: true, distancesM };
}
