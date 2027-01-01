import type { Network } from '@kitnidoor/routing';
import { fitOf, placesOf, type Chain, type Fit } from './align.ts';
import { positionAt } from './line.ts';
import { findStops, type FoundStop } from './stops.ts';
import { startsOf, tracesOf, type Ride, type Trace, type VehicleKind } from './trace.ts';

/** One direction of a route, found from rides. */
export interface FoundRoute extends Chain {
  kind: VehicleKind;
  /** What most riders read on the front. Empty if nobody noted it. */
  name: string;
  rides: number;
  stops: FoundStop[];
  /** Usual seconds from the first stop to each stop. */
  timesS: number[];
  /** Half of the usual gap between two vehicles, from what riders said. */
  waitS: number | null;
  /** Earliest and latest time of day that somebody rode. Seconds since midnight. */
  seenS: [first: number, last: number];
}

/** Nobody can draw a route on the map alone. So many rides must agree on each part of it. */
export const LEAST_RIDES = 3;
const LEAST_ROUTE_M = 1500;
/** At both sides of a crossing, rides end a little earlier or later. */
const LOOSE_END_M = 260;
/** Rides of one route may be this far apart inside their common part. */
const MOST_APART_SHARE = 0.12;
const MOST_APART_M = 150;
/** Two rides are joined to a longer route only if they share this much of the shorter one. */
const JOIN_SHARE = 0.5;
const JOIN_SHARE_SAME_NAME = 0.2;
const JOIN_LEAST_M = 900;
/** A route that lies on another one this much is the same route. */
const SAME_SHARE = 0.92;
/** One that is mostly the same needs its own proof: a fair share of the rides of the larger one. */
const VARIANT_SHARE = 0.6;
const VARIANT_RIDES = 0.3;

interface Group extends Chain {
  kind: VehicleKind;
  names: Map<string, number>;
  members: { trace: Trace; fit: Fit }[];
  places: Map<number, number>;
}

/**
 * Finds routes in rides. People get on and off anywhere, so each ride is only a piece. It is the
 * same puzzle as reading DNA from short pieces, and it is solved in the same three steps:
 *
 * 1. **Overlap and layout.** Start with the longest rides. A ride that lies on a known route belongs
 *    to it. One that overlaps its end makes it longer. Everything else begins a new route.
 * 2. **Consensus.** All rides of a route vote for its roads, which removes detours and GPS errors.
 * 3. **Proof.** Parts with fewer than three rides are cut off.
 */
export function discover(net: Network, rides: readonly Ride[]): FoundRoute[] {
  const traces = rides
    .flatMap((ride) => tracesOf(net, ride))
    .sort((a, b) => b.toM - b.fromM - (a.toM - a.fromM) || (a.ride.id < b.ride.id ? -1 : 1));
  const groups: Group[] = [];
  for (const trace of traces) {
    let isPlaced = false;
    for (const group of groups) {
      if (group.kind !== trace.ride.kind) continue;
      const fit = fitOf(trace, group, group.places);
      if (!fit || !isSameWay(fit) || namesDiffer(group, trace)) continue;
      const isInside = fit.rideBeforeM <= LOOSE_END_M && fit.rideAfterM <= LOOSE_END_M;
      if (!isInside && (isPlaced || !canJoin(group, trace, fit))) continue;
      if (!isInside) extend(net, group, trace, fit);
      group.members.push({ trace, fit });
      count(group.names, nameOf(trace));
      isPlaced = true;
    }
    if (!isPlaced) groups.push(newGroup(trace));
  }

  const routes = groups.flatMap((group) => agree(net, group, traces) ?? []);
  // The longest first, so that a part of a route is dropped and not the whole.
  routes.sort((a, b) => b.startsM.at(-1)! - a.startsM.at(-1)! || b.rides - a.rides);
  const kept: FoundRoute[] = [];
  for (const route of routes) {
    const isKnown = kept.some((other) => {
      if (other.kind !== route.kind || (other.name && route.name && other.name !== route.name)) {
        return false;
      }
      const share = shareAlong(net, route, other);
      return (
        share > SAME_SHARE || (share > VARIANT_SHARE && route.rides < other.rides * VARIANT_RIDES)
      );
    });
    if (!isKnown) kept.push(route);
  }
  return kept;
}

const nameOf = ({ ride }: Trace) =>
  ride.line
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, ' ')
    .trim();
function count(names: Map<string, number>, name: string): void {
  if (name !== '') names.set(name, (names.get(name) ?? 0) + 1);
}
const mostCommon = (names: Map<string, number>) =>
  [...names].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0] ?? '';
/** Two different numbers on the front are two routes, even on the same roads. */
function namesDiffer(group: Group, trace: Trace): boolean {
  const [ours, theirs] = [mostCommon(group.names), nameOf(trace)];
  return ours !== '' && theirs !== '' && ours !== theirs;
}

function newGroup(trace: Trace): Group {
  const names = new Map<string, number>();
  count(names, nameOf(trace));
  const { ways, startsM } = trace;
  const places = placesOf(ways);
  const fit = fitOf(trace, trace, places)!;
  return {
    kind: trace.ride.kind,
    names,
    ways: [...ways],
    startsM: [...startsM],
    places,
    members: [{ trace, fit }],
  };
}

/** True if the two never part and come together again, and do not both go on in different ways. */
function isSameWay(fit: Fit): boolean {
  return (
    fit.apartM <= fit.commonM * MOST_APART_SHARE + MOST_APART_M &&
    Math.min(fit.rideBeforeM, fit.routeBeforeM) <= LOOSE_END_M &&
    Math.min(fit.rideAfterM, fit.routeAfterM) <= LOOSE_END_M
  );
}

function canJoin(group: Group, trace: Trace, fit: Fit): boolean {
  const shorterM = Math.min(trace.startsM.at(-1)!, group.startsM.at(-1)!);
  const isSameName = nameOf(trace) !== '' && nameOf(trace) === mostCommon(group.names);
  const share = isSameName ? JOIN_SHARE_SAME_NAME : JOIN_SHARE;
  return fit.commonM >= Math.max(JOIN_LEAST_M, shorterM * share);
}

/** Adds the roads that the ride has before and after the route. */
function extend(net: Network, group: Group, trace: Trace, fit: Fit): void {
  const first = fit.places.findIndex((place) => place >= 0);
  const last = fit.places.findLastIndex((place) => place >= 0);
  const head = fit.rideBeforeM > LOOSE_END_M ? trace.ways.slice(0, first) : [];
  const tail = fit.rideAfterM > LOOSE_END_M ? trace.ways.slice(last + 1) : [];
  const from = head.length > 0 ? fit.places[first]! : 0;
  const to = tail.length > 0 ? fit.places[last]! + 1 : group.ways.length;
  group.ways = [...head, ...group.ways.slice(from, to), ...tail];
  group.startsM = startsOf(net, group.ways);
  group.places = placesOf(group.ways);
}

const SAMPLE_M = 120;
const SAME_STREET_M = 45;
/**
 * How much of a route runs along another one, in the same direction. Compared by place and not by
 * road: a wide street is two roads side by side on the map, and GPS cannot tell them apart.
 */
function shareAlong(net: Network, route: Chain, other: Chain): number {
  const placesOn = ({ ways }: Chain) => {
    const { lengthM, at } = positionAt(ways.flatMap((way) => net.shapeOf(way)));
    return Array.from({ length: Math.ceil(lengthM / SAMPLE_M) + 1 }, (_, index) =>
      at(Math.min(lengthM, index * SAMPLE_M)),
    );
  };
  const [mine, theirs] = [placesOn(route), placesOn(other)];
  let [near, last] = [0, 0];
  for (const [x, y] of mine) {
    // The first place at or after the last one that is close enough.
    const found = theirs.findIndex(
      ([ox, oy], index) =>
        index >= last && Math.hypot(ox - x, oy - y) < SAMPLE_M / 2 + SAME_STREET_M,
    );
    if (found < 0) continue;
    near++;
    last = found;
  }
  return near / mine.length;
}

/** The roads for which most rides vote, without the parts that too few have seen. */
function agree(net: Network, group: Group, traces: readonly Trace[]): FoundRoute | null {
  // Rides that were sorted in before the route grew are looked at again.
  const members = traces.flatMap((trace) => {
    if (trace.ride.kind !== group.kind || namesDiffer(group, trace)) return [];
    const fit = fitOf(trace, group, group.places);
    if (!fit || !isSameWay(fit)) return [];
    if (fit.rideBeforeM > LOOSE_END_M || fit.rideAfterM > LOOSE_END_M) return [];
    return [trace];
  });
  if (new Set(members.map(({ ride }) => ride.id)).size < LEAST_RIDES) return null;

  const ways = vote(net, members);
  if (!ways) return null;
  const chain: Chain = { ways, startsM: startsOf(net, ways) };
  if (chain.startsM.at(-1)! < LEAST_ROUTE_M) return null;
  const places = placesOf(ways);
  const fitted = members.flatMap((trace) => {
    const fit = fitOf(trace, chain, places);
    return fit && fit.commonM > (trace.toM - trace.fromM) * 0.6 ? [{ trace, fit }] : [];
  });
  if (fitted.length < LEAST_RIDES) return null;
  const { stops, timesS } = findStops(chain, fitted);
  if (stops.length < 2) return null;
  const waits = fitted.flatMap(({ trace }) => trace.ride.waitS ?? []);
  const times = fitted.map(({ trace }) => trace.ride.startS).sort((a, b) => a - b);
  return {
    ...chain,
    kind: group.kind,
    name: mostCommon(group.names),
    rides: new Set(fitted.map(({ trace }) => trace.ride.id)).size,
    stops,
    timesS,
    waitS: waits.length >= LEAST_RIDES ? waits.reduce((a, b) => a + b, 0) / waits.length : null,
    seenS: [times[0]!, times.at(-1)!],
  };
}

/**
 * The most trusted chain of roads. Roads and the steps between them come from the rides, and a road
 * costs less the more rides use it. The cheapest way from the first to the last trusted road wins.
 */
function vote(net: Network, members: readonly Trace[]): number[] | null {
  const seen = new Map<number, number>();
  const steps = new Map<number, Map<number, number>>();
  for (const { ways } of members) {
    for (const way of new Set(ways)) seen.set(way, (seen.get(way) ?? 0) + 1);
    for (const [index, way] of ways.entries()) {
      const next = ways[index + 1];
      if (next === undefined) continue;
      const onward = steps.get(way) ?? new Map<number, number>();
      onward.set(next, (onward.get(next) ?? 0) + 1);
      steps.set(way, onward);
    }
  }
  const isTrusted = (way: number) => (seen.get(way) ?? 0) >= LEAST_RIDES;
  // How far each road lies along the route, by the ride that knows it. Rides are pieces, so their
  // own metres are shifted onto a common scale first.
  const order = orderOf(members, isTrusted);
  if (order.length < 2) return null;
  const [start, goal] = [order[0]!, order.at(-1)!];

  const cost = new Map<number, number>([[start, 0]]);
  const before = new Map<number, number>();
  const open = new Set([start]);
  const isDone = new Set<number>();
  while (open.size > 0) {
    let way = -1;
    for (const each of open) if (way < 0 || cost.get(each)! < cost.get(way)!) way = each;
    if (way === goal) break;
    open.delete(way);
    isDone.add(way);
    for (const next of steps.get(way)?.keys() ?? []) {
      if (isDone.has(next) || !isTrusted(next)) continue;
      const total = cost.get(way)! + net.lengthM[next >> 1]! / seen.get(next)!;
      if (total >= (cost.get(next) ?? Infinity)) continue;
      cost.set(next, total);
      before.set(next, way);
      open.add(next);
    }
  }
  if (!cost.has(goal)) return null;
  const ways = [goal];
  for (let way = before.get(goal); way !== undefined; way = before.get(way)) ways.push(way);
  return ways.reverse();
}

/** Trusted roads from the start of the route to its end. */
function orderOf(members: readonly Trace[], isTrusted: (way: number) => boolean): number[] {
  const atM = new Map<number, number>();
  // The longest ride gives the scale. Each next one is moved to where it overlaps.
  let left = [...members];
  while (left.length > 0) {
    const waiting: Trace[] = [];
    for (const trace of left) {
      const shifts = trace.ways.flatMap((way, index) => {
        const known = atM.get(way);
        return known === undefined ? [] : [known - trace.startsM[index]!];
      });
      if (atM.size > 0 && shifts.length === 0) {
        waiting.push(trace);
        continue;
      }
      shifts.sort((a, b) => a - b);
      const shiftM = shifts[shifts.length >> 1] ?? 0;
      for (const [index, way] of trace.ways.entries()) {
        if (!atM.has(way)) atM.set(way, trace.startsM[index]! + shiftM);
      }
    }
    if (waiting.length === left.length) break;
    left = waiting;
  }
  return [...atM]
    .filter(([way]) => isTrusted(way))
    .sort((a, b) => a[1] - b[1])
    .map(([way]) => way);
}
