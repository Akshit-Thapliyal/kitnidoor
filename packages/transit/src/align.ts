import type { Trace } from './trace.ts';

/** A chain of roads with the metres where each begins. */
export type Chain = Pick<Trace, 'ways' | 'startsM'>;

/** How a ride lies on a route. All lengths in metres. */
export interface Fit {
  /** For each road of the ride: its place in the route, or -1. */
  places: number[];
  commonM: number;
  /** Beside each other between the first and the last common road. */
  apartM: number;
  /** What the ride and the route have before and after the common part. */
  rideBeforeM: number;
  rideAfterM: number;
  routeBeforeM: number;
  routeAfterM: number;
}

/**
 * The longest run of common roads in the same order. Each road of the ride looks up where it is in
 * the route, and the longest rising chain of these places wins. That is much quicker than comparing
 * everything with everything.
 */
export function fitOf(ride: Chain, route: Chain, placeIn = placesOf(route.ways)): Fit | null {
  // `tails[n]` is the ride index that ends the best rising chain of n + 1 roads.
  const tails: number[] = [];
  const place = new Int32Array(ride.ways.length).fill(-1);
  const before = new Int32Array(ride.ways.length).fill(-1);
  for (const [index, way] of ride.ways.entries()) {
    const at = placeIn.get(way);
    if (at === undefined) continue;
    place[index] = at;
    let [low, high] = [0, tails.length];
    while (low < high) {
      const middle = (low + high) >> 1;
      if (place[tails[middle]!]! < at) low = middle + 1;
      else high = middle;
    }
    before[index] = low > 0 ? tails[low - 1]! : -1;
    tails[low] = index;
  }
  const last = tails.at(-1);
  if (last === undefined) return null;
  const places = Array.from<number>({ length: ride.ways.length }).fill(-1);
  let commonM = 0;
  let first = last;
  for (let index = last; index >= 0; index = before[index]!) {
    places[index] = place[index]!;
    commonM += ride.startsM[index + 1]! - ride.startsM[index]!;
    first = index;
  }
  const [firstPlace, lastPlace] = [places[first]!, places[last]!];
  const rideM = ride.startsM[last + 1]! - ride.startsM[first]!;
  const routeM = route.startsM[lastPlace + 1]! - route.startsM[firstPlace]!;
  return {
    places,
    commonM,
    apartM: rideM - commonM + (routeM - commonM),
    rideBeforeM: ride.startsM[first]!,
    rideAfterM: ride.startsM.at(-1)! - ride.startsM[last + 1]!,
    routeBeforeM: route.startsM[firstPlace]!,
    routeAfterM: route.startsM.at(-1)! - route.startsM[lastPlace + 1]!,
  };
}

/** Where each road is in a chain. A road that is driven twice counts where it comes first. */
export function placesOf(ways: readonly number[]): Map<number, number> {
  const places = new Map<number, number>();
  for (const [index, way] of ways.entries()) if (!places.has(way)) places.set(way, index);
  return places;
}
