/**
 * An INVENTED network of buses and Vikrams on the real roads of Dehradun, and invented rides on it.
 * Discovery can only be measured where the truth is known. None of these routes is a real one.
 */
import { projectionAt, type Point } from '@kitnidoor/map';
import {
  closestOn,
  costsFor,
  lengthOf,
  Matcher,
  normalFrom,
  rideAlong,
  type Costs,
  type Fix,
  type Halt,
  type Matched,
  type Path,
} from '@kitnidoor/routing';
import type { Ride, VehicleKind } from '@kitnidoor/transit';
import { loadRoads } from './roads.ts';

const { net, index, router } = loadRoads();
const costs = costsFor(net, 'car');
const matcher = new Matcher(net, index, costs);
export { costs, matcher, net };
export const projection = projectionAt(78.04, 30.33);

const PLACES = {
  isbt: [77.998, 30.288],
  clockTower: [78.0419, 30.3246],
  rajpur: [78.0935, 30.391],
  premNagar: [77.96, 30.3345],
  ballupur: [78.013, 30.333],
  raipur: [78.095, 30.308],
  clementTown: [78.0065, 30.267],
  sahastradhara: [78.129, 30.387],
  jogiwala: [78.072, 30.283],
  doiwala: [78.124, 30.176],
  garhi: [78.02, 30.352],
} satisfies Record<string, [number, number]>;
type PlaceName = keyof typeof PLACES;

export interface TrueRoute {
  kind: VehicleKind;
  name: string;
  path: Path;
  lengthM: number;
  /** Metres from the start. */
  stops: number[];
  /** Red lights and busy crossings, where vehicles wait but nobody gets on. */
  lights: number[];
  gapS: number;
}
const PLANS: [VehicleKind, string, PlaceName[], gapMin: number][] = [
  ['bus', 'A', ['isbt', 'clockTower', 'rajpur'], 15],
  ['bus', 'B', ['premNagar', 'ballupur', 'clockTower', 'raipur'], 20],
  ['vikram', 'C', ['clementTown', 'isbt', 'clockTower'], 8],
  ['vikram', 'D', ['clockTower', 'sahastradhara'], 12],
  ['bus', 'E', ['clockTower', 'jogiwala', 'doiwala'], 25],
  ['vikram', 'F', ['clockTower', 'ballupur', 'garhi'], 10],
  ['bus', 'G', ['isbt', 'jogiwala', 'raipur'], 30],
];

const isOpen = (road: number) =>
  Math.min(costs.ways[road * 2] ?? Infinity, costs.ways[road * 2 + 1] ?? Infinity) < Infinity;

/** The quickest way through all places, as one path. */
function pathThrough(names: readonly PlaceName[]): Path {
  // Only trunk to tertiary roads, as buses use them. The places are moved onto these.
  const isLarge = (road: number) => isOpen(road) && (net.kind[road] ?? 99) <= 5;
  const spots = names.map((name) => index.nearest(projection.toMetres(...PLACES[name]), isLarge)!);
  const ways: number[] = [];
  let seconds = 0;
  for (const [at, to] of spots.entries()) {
    const from = spots[at - 1];
    if (!from) continue;
    const part = router.find(costs, from, to);
    if (!part) throw new Error(`No way to ${names[at]}`);
    seconds += part.seconds;
    ways.push(...(ways.at(-1) === part.ways[0] ? part.ways.slice(1) : part.ways));
  }
  return { ways, seconds, from: spots[0]!, to: spots.at(-1)! };
}

const passed = (way: number, alongM: number) =>
  way & 1 ? net.lengthM[way >> 1]! - alongM : alongM;
/** The part of a path between two distances. */
function cut(path: Path, fromM: number, toM: number): Path {
  let startM = -passed(path.ways[0]!, path.from.alongM);
  const ways: number[] = [];
  const at = (way: number, metres: number) => {
    const lengthM = net.lengthM[way >> 1]!;
    const alongM = Math.min(lengthM, Math.max(0, way & 1 ? lengthM - metres : metres));
    return { road: way >> 1, at: [0, 0] as Point, alongM, awayM: 0 };
  };
  let [from, to] = [path.from, path.to];
  for (const way of path.ways) {
    const endM = startM + net.lengthM[way >> 1]!;
    if (endM > fromM && startM < toM) {
      if (ways.length === 0) from = startM <= fromM ? at(way, fromM - startM) : path.from;
      ways.push(way);
      if (endM >= toM) to = at(way, toM - startM);
    }
    startM = endM;
  }
  const exact = (place: typeof from, way: number) => {
    const shape = net.shapeOf(way);
    let leftM = passed(way, place.alongM);
    for (const [index, point] of shape.entries()) {
      const next = shape[index + 1];
      if (!next) return { ...place, at: point };
      const lengthM = Math.hypot(next[0] - point[0], next[1] - point[1]);
      if (leftM <= lengthM) {
        const share = leftM / Math.max(0.01, lengthM);
        const spot: Point = [
          point[0] + (next[0] - point[0]) * share,
          point[1] + (next[1] - point[1]) * share,
        ];
        return { ...closestOn(net, way >> 1, spot) };
      }
      leftM -= lengthM;
    }
    return place;
  };
  return { ways, seconds: 0, from: exact(from, ways[0]!), to: exact(to, ways.at(-1)!) };
}

/** Both directions of every invented route. */
export function trueRoutes(random: () => number): TrueRoute[] {
  return PLANS.flatMap(([kind, name, places, gapMin]) =>
    [places, places.toReversed()].map((through) => {
      const path = pathThrough(through);
      const lengthM = lengthOf(net, path);
      const everyM = kind === 'bus' ? 650 : 480;
      const count = Math.max(2, Math.round(lengthM / everyM));
      const stops = Array.from({ length: count + 1 }, (_, at) => {
        const isEnd = at === 0 || at === count;
        return (lengthM * at) / count + (isEnd ? 0 : (random() - 0.5) * everyM * 0.45);
      });
      const lights = Array.from(
        { length: Math.floor(lengthM / 1600) },
        (_, at) => (at + 0.2 + random() * 0.6) * 1600,
      );
      return { kind, name, path, lengthM, stops, lights, gapS: gapMin * 60 };
    }),
  );
}

/** What the server gets: places on roads from the phone, rounded. It matches them once more. */
function asSent(pieces: readonly Matched[]): Fix[] {
  return pieces.flatMap(({ placed }) =>
    placed.map(({ at, timeS }) => {
      const [lng, lat] = projection.toLngLat(...at);
      const rounded = projection.toMetres(Number(lng.toFixed(5)), Number(lat.toFixed(5)));
      return { at: rounded, timeS: Math.round(timeS), accuracyM: 6 };
    }),
  );
}

/** Mornings are worst at half past nine, evenings at six. */
const rush = (hour: number) =>
  Math.exp(-(((hour - 9.5) / 1.3) ** 2)) + 1.15 * Math.exp(-(((hour - 18) / 1.6) ** 2));
/** INVENTED traffic: town roads are slow in both rushes, and each part of the city differs. */
export function trafficOn(way: number, hour: number): number {
  const [x, y] = net.shapeOf(way)[0]!;
  // Neighbouring roads are alike. The numbers have no meaning but to differ from place to place.
  const place = 0.5 + 0.5 * Math.sin(x / 900 + 1.3) * Math.cos(y / 1100 - 0.4);
  const town = (net.town[way >> 1] ?? 0) / 15;
  return (0.85 + 0.35 * place) * (1 + rush(hour) * (0.15 + 1.1 * town * place));
}
const slowCosts = new Map<number, Costs>();
/** The same roads at one hour of the invented traffic. */
export function costsAt(hour: number): Costs {
  const quarter = Math.floor(hour * 4) / 4;
  const known = slowCosts.get(quarter);
  if (known) return known;
  const pace = Float32Array.from(costs.ways, (_, way) => trafficOn(way, quarter));
  const slow = costsFor(net, 'car', pace);
  slowCosts.set(quarter, slow);
  return slow;
}

let rides = 0;
/** Places that an average phone writes down between two stops of a route. */
export function recordOn(route: TrueRoute, random: () => number, hasTraffic: boolean) {
  const { stops, lights, lengthM, path, kind } = route;
  let [on, off] = [0, 0];
  // Short hops are rare: people walk them.
  while (stops[off]! - stops[on]! < Math.min(1500, lengthM * 0.4)) {
    on = Math.floor(random() ** 1.5 * (stops.length - 1));
    off = on + 1 + Math.floor((1 - random() ** 1.5) * (stops.length - 1 - on));
  }
  const [fromM, toM] = [stops[on]!, stops[off]!];
  const halts: Halt[] = [];
  for (const stopM of stops.slice(on + 1, off)) {
    const atM = stopM - fromM + normalFrom(random) * 12;
    if (random() < (kind === 'bus' ? 0.65 : 0.5)) halts.push({ atM, seconds: 8 + random() * 22 });
  }
  for (const lightM of lights) {
    if (lightM > fromM && lightM < toM && random() < 0.4) {
      halts.push({ atM: lightM - fromM - random() * 40, seconds: 10 + random() * 45 });
    }
  }
  const phone = { everyS: 4 + Math.floor(random() * 5), errorM: 4 + random() * 11, silent: 0.02 };
  const startS = Math.round((7 + random() * 13) * 3600);
  const speeds = hasTraffic ? costsAt(startS / 3600) : costs;
  const { fixes } = rideAlong(net, speeds, cut(path, fromM, toM), phone, random, { halts });
  return { fixes, startS };
}

/** Somebody waits, gets on at one stop and off at a later one. */
export function rideOn(
  route: TrueRoute,
  random: () => number,
  { tellsName = 0.5, hasTraffic = false } = {},
): Ride {
  const { fixes, startS } = recordOn(route, random, hasTraffic);
  const { kind } = route;
  return {
    id: `simulated-${String(++rides).padStart(5, '0')}`,
    kind,
    line: random() < tellsName ? route.name : '',
    startS,
    waitS: random() < 0.6 ? Math.round((random() * route.gapS) / 60) * 60 : null,
    pieces: matcher.match(asSent(matcher.match(fixes))),
  };
}
