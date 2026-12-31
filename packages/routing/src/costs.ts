import { ALLOWS, ROAD_KINDS, turnDeg, type Network, type RoadKind } from './network.ts';

export const MODES = ['car', 'scooter', 'foot'] as const;
export type Mode = (typeof MODES)[number];

/**
 * Usual speeds in km/h: in open country, and in the densest part of the city. These are estimates.
 * Recorded rides replace them road by road (see `Costs.from`).
 */
const CAR_KMH: Record<RoadKind, [open: number, dense: number]> = {
  motorway: [80, 60],
  trunk: [52, 21],
  primary: [48, 19],
  secondary: [42, 18],
  tertiary: [35, 17],
  lane: [27, 15],
  residential: [23, 13],
  living: [14, 10],
  service: [15, 10],
  track: [12, 8],
  path: [4, 4],
  steps: [2, 2],
};
const SCOOTER_MOST_KMH = 48;
/** A scooter slips past standing cars. */
const SCOOTER_GAIN_IN_TOWN = 1.22;
const WALK_KMH = 4.8;
/** Naismith's rule: ten minutes more for each 100 m of climb. */
const WALK_S_PER_CLIMB_M = 6;
const ROUGH_SHARE = 0.6;
/** So many degrees of bends in 100 m halve the speed. A road with hairpins has 100 to 200. */
const BEND_HALVES_AT = 200;
/**
 * A rise of 10 m in 100 m halves the speed, and drivers avoid anything much steeper. Going down
 * counts half. Main roads into the hills rise by 5 to 6 m.
 */
const STEEP_HALVES_AT = 0.1;
const SHORTEST_SLOPE_M = 180;

/** Seconds for each way, and for each turn. Infinity where this mode may not go. */
export interface Costs {
  mode: Mode;
  ways: Float32Array;
}

function secondsFor(net: Network, road: number, mode: Mode, climbM: number, dropM: number): number {
  const lengthM = net.lengthM[road] ?? 0;
  const kind = ROAD_KINDS[net.kind[road] ?? 0] ?? 'lane';
  const isRough = ((net.allows[road] ?? 0) & ALLOWS.rough) !== 0;
  if (mode === 'foot') {
    const pace = kind === 'steps' ? WALK_KMH * 0.5 : WALK_KMH;
    return (lengthM / pace) * 3.6 + climbM * WALK_S_PER_CLIMB_M;
  }
  const [open, dense] = CAR_KMH[kind];
  const town = (net.town[road] ?? 0) / 15;
  let kmh = open + (dense - open) * town ** 0.5;
  if (mode === 'scooter')
    kmh = Math.min(SCOOTER_MOST_KMH, kmh * (1 + (SCOOTER_GAIN_IN_TOWN - 1) * town));
  if (isRough) kmh *= ROUGH_SHARE;
  const bendsPer100M = ((net.bendDeg[road] ?? 0) / Math.max(40, lengthM)) * 100;
  kmh /= 1 + Math.min(1.4, bendsPer100M / BEND_HALVES_AT);
  const slope = (climbM + dropM / 2) / Math.max(SHORTEST_SLOPE_M, lengthM);
  kmh /= 1 + (slope / STEEP_HALVES_AT) ** 3;
  return (lengthM / kmh) * 3.6;
}

/**
 * Seconds for every way. `slower` holds a factor for each way, at least 1, from recorded rides at
 * the chosen hour.
 */
export function costsFor(net: Network, mode: Mode, slower?: Float32Array): Costs {
  const ways = new Float32Array(net.roadCount * 2);
  for (let road = 0; road < net.roadCount; road++) {
    const allows = net.allows[road] ?? 0;
    const isFoot = mode === 'foot';
    const [climb, drop] = [net.climbM[road] ?? 0, net.dropM[road] ?? 0];
    for (const [way, bit, climbM, dropM] of [
      [road * 2, ALLOWS.wheelsForward, climb, drop],
      [road * 2 + 1, ALLOWS.wheelsBackward, drop, climb],
    ] as const) {
      const isOpen = (allows & (isFoot ? ALLOWS.foot : bit)) !== 0;
      const factor = isFoot ? 1 : Math.max(1, slower?.[way] ?? 1);
      ways[way] = isOpen ? secondsFor(net, road, mode, climbM, dropM) * factor : Infinity;
    }
  }
  return { mode, ways };
}

const TURN_BACK_S = { car: 45, scooter: 20, foot: 0 } as const;

/** Seconds to go from one way into the next. India drives on the left, so a right turn waits. */
export function turnCost(net: Network, mode: Mode, from: number, to: number): number {
  if ((from ^ 1) === to) {
    // At the end of a lane, turning back is the only way on.
    return TURN_BACK_S[mode] * (net.roadsAt(net.head[from] ?? 0) === 1 ? 0.4 : 1);
  }
  if (mode === 'foot') return 0;
  const [roadFrom, roadTo] = [from >> 1, to >> 1];
  if (((net.allows[roadFrom] ?? 0) & ALLOWS.roundabout) !== 0) return 0;
  if (net.roadsAt(net.head[from] ?? 0) < 3) return 0;
  const angle = turnDeg(net.endDeg[from] ?? 0, net.startDeg[to] ?? 0);
  const size = Math.abs(angle);
  let seconds = size < 30 ? 0 : angle < 0 ? 3 : 7;
  if (size > 120) seconds += 6;
  // Joining a much larger road means waiting for a gap.
  if ((net.kind[roadTo] ?? 0) + 2 <= (net.kind[roadFrom] ?? 0)) seconds += 4;
  return mode === 'scooter' ? seconds * 0.7 : seconds;
}
