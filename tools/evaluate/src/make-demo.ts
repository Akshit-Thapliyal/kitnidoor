/**
 * Makes the demo of the pages for schools and companies: INVENTED bus lines on the real roads of
 * Dehradun. Our own router finds their roads and times them, with the invented rush hours of
 * `sample-city.ts`. Run with `npm run demo:make`. The same seed gives the same trips.
 */
import { measureLine, placeStops } from '@kitnidoor/eta';
import type { Point } from '@kitnidoor/map';
import {
  lineOf,
  normalFrom,
  randomFrom,
  secondsOf,
  type OnRoad,
  type Path,
} from '@kitnidoor/routing';
import { simplified } from '@kitnidoor/transit';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { loadRoads } from './roads.ts';
import { costs, costsAt, projection } from './sample-city.ts';

const DAY = '2026-11-09';
const FROM = Date.parse(`${DAY}T08:00:00+05:30`);
const TO = Date.parse(`${DAY}T11:00:00+05:30`);
const DAY_MS = 86_400_000;
const PAST_DAYS = 6;
const API = path.resolve(import.meta.dirname, '../../../apps/api/src');
/** A bus is slower than a car, before it even stops. */
const BUS_FACTOR = 1.15;
const HALT_S = 30;
/** Points this close to the line do not change how it looks. */
const SPARE_M = 1.5;

type Place = [name: string, lng: number, lat: number];
interface Plan {
  code: string;
  color: string;
  everyMin: number;
  places: Place[];
}
/** All four meet at the Clock Tower, so that the sign on the front page has something to show. */
const PLANS: Plan[] = [
  {
    code: 'K1',
    color: '#0b7a75',
    everyMin: 16,
    places: [
      ['ISBT', 77.998, 30.288],
      ['Majra', 78.0085, 30.2965],
      ['Saharanpur Chowk', 78.0275, 30.3165],
      ['Clock Tower', 78.0419, 30.3246],
      ['Dilaram Chowk', 78.0545, 30.3395],
      ['Jakhan', 78.0687, 30.3627],
      ['Rajpur', 78.0935, 30.391],
    ],
  },
  {
    code: 'K2',
    color: '#c2410c',
    everyMin: 18,
    places: [
      ['Prem Nagar', 77.96, 30.3345],
      ['FRI Gate', 77.996, 30.3335],
      ['Ballupur Chowk', 78.013, 30.333],
      ['Bindal Bridge', 78.0335, 30.327],
      ['Clock Tower', 78.0419, 30.3246],
      ['Survey Chowk', 78.0525, 30.3245],
      ['Sahastradhara Crossing', 78.0735, 30.326],
      ['Raipur', 78.095, 30.308],
    ],
  },
  {
    code: 'K3',
    color: '#1d4ed8',
    everyMin: 21,
    places: [
      ['Clement Town', 78.0065, 30.267],
      ['ISBT', 77.998, 30.288],
      ['Clock Tower', 78.0419, 30.3246],
      ['Survey Chowk', 78.0525, 30.3245],
      ['IT Park', 78.0795, 30.3655],
      ['Sahastradhara', 78.129, 30.387],
    ],
  },
  {
    code: 'K4',
    color: '#a21caf',
    everyMin: 20,
    places: [
      ['Garhi Cantt', 78.02, 30.352],
      ['Ballupur Chowk', 78.013, 30.333],
      ['Clock Tower', 78.0419, 30.3246],
      ['Rispana Bridge', 78.0555, 30.2935],
      ['Jogiwala', 78.072, 30.283],
      ['Harrawala', 78.0905, 30.2585],
    ],
  },
];

const { net, index, router } = loadRoads();
/** Buses use trunk to tertiary roads. */
const isForBuses = (road: number) =>
  (net.kind[road] ?? 99) <= 5 &&
  Math.min(costs.ways[road * 2] ?? Infinity, costs.ways[road * 2 + 1] ?? Infinity) < Infinity;

const short = (point: Point): [number, number] => {
  const [lng, lat] = projection.toLngLat(...point);
  return [Number(lng.toFixed(5)), Number(lat.toFixed(5))];
};

/** A stop this close to the straight way between its neighbours is moved to it. */
const BESIDE_M = 700;
/** Without this, a bus would leave its road for a stop around the corner and come back. */
function besideRoad(places: readonly Point[], at: number): Point {
  const [before, place, after] = [places[at - 1], places[at]!, places[at + 1]];
  if (!before || !after) return place;
  const [from, to] = [index.nearest(before, isForBuses), index.nearest(after, isForBuses)];
  const way = from && to && router.find(costs, from, to);
  if (!way) return place;
  const awayM = ([x, y]: Point) => Math.hypot(x - place[0], y - place[1]);
  const closest = lineOf(net, way).reduce((a, b) => (awayM(b) < awayM(a) ? b : a));
  return awayM(closest) < BESIDE_M ? closest : place;
}

/** A bus does not turn back at a stop. This many seconds make every other way better. */
const TURN_BACK_S = 900;

/**
 * The road of a line, piece by piece from stop to stop. Large roads are divided, and a stop on the
 * wrong side costs a long way to the next gap. So every road near a stop is tried, and those that
 * make the whole line quickest are kept.
 */
function findRoad(places: readonly Place[]) {
  const wanted = places.map(([, lng, lat]) => projection.toMetres(lng, lat));
  const options = places.map(([name], at) => {
    const near = index.around(besideRoad(wanted, at), isForBuses);
    if (near.length === 0) throw new Error(`No road for buses at ${name}`);
    return near;
  });
  interface Way {
    seconds: number;
    spots: OnRoad[];
    pieces: Path[];
  }
  let best = options[0]!.map((spot): Way => ({ seconds: 0, spots: [spot], pieces: [] }));
  for (const spots of options.slice(1)) {
    best = spots.flatMap((spot) => {
      const ways = best.flatMap((before) => {
        const piece = router.find(costs, before.spots.at(-1)!, spot);
        if (!piece) return [];
        const last = before.pieces.at(-1)?.ways.at(-1);
        const turnsBack = last !== undefined && piece.ways[0] === (last ^ 1);
        const seconds = before.seconds + piece.seconds + (turnsBack ? TURN_BACK_S : 0);
        return [{ seconds, spots: [...before.spots, spot], pieces: [...before.pieces, piece] }];
      });
      const [first, ...others] = ways;
      return first ? [others.reduce((a, b) => (b.seconds < a.seconds ? b : a), first)] : [];
    });
  }
  const [first, ...others] = best;
  if (!first) throw new Error(`No way from ${places[0]?.[0]} to ${places.at(-1)?.[0]}`);
  const { pieces, spots } = others.reduce((a, b) => (b.seconds < a.seconds ? b : a), first);
  const line = pieces.flatMap((piece, at) => lineOf(net, piece).slice(at === 0 ? 0 : 1));
  return {
    pieces,
    path: simplified(line, SPARE_M).map(short),
    stops: spots.map(({ at }) => short(at)),
  };
}

const random = randomFrom(9);
const hourAt = (atMs: number) => (((atMs / 3600_000 + 5.5) % 24) + 24) % 24;

const routes = PLANS.map(({ code, color, everyMin, places }) => {
  const road = findRoad(places);
  const placed = placeStops(measureLine(road.path), road.stops);
  if (!placed.ok) throw new Error(`Stop ${placed.index} of ${code} is not on its road`);
  const known = new Map<string, number>();
  const drivingS = (piece: number, atMs: number) => {
    const quarter = Math.floor(hourAt(atMs) * 4) / 4;
    const key = `${piece} ${quarter}`;
    const seconds =
      known.get(key) ?? secondsOf(net, costsAt(quarter), road.pieces[piece]!) * BUS_FACTOR;
    known.set(key, seconds);
    return seconds;
  };
  const plan = [0];
  for (const piece of road.pieces.keys()) {
    plan.push(plan[piece]! + drivingS(piece, FROM + 3600_000) + HALT_S);
  }
  /** One trip: some days the whole road is slow, and each piece has its own luck. */
  const drive = (startMs: number) => {
    const day = Math.exp(normalFrom(random) * 0.13);
    let nowS = Math.max(0, 40 + normalFrom(random) * 60);
    const times = places.map((_, stop) => {
      if (stop > 0) {
        const luck = day * Math.exp(normalFrom(random) * 0.1);
        nowS += drivingS(stop - 1, startMs + nowS * 1000) * luck;
      }
      const arrivedS = Math.round(nowS);
      nowS += 15 + random() * 35;
      return [arrivedS, Math.round(nowS)];
    });
    return { plannedStart: new Date(startMs).toISOString(), times };
  };
  const totalMs = (plan.at(-1) ?? 0) * 1000;
  const startsOn = (day: number, fromMs: number) => {
    const starts = [];
    for (let at = fromMs; at < TO; at += everyMin * 60_000) starts.push(at - day * DAY_MS);
    return starts;
  };
  // Buses that are on the road at the first moment have to have started before it.
  const firstMs = FROM - Math.ceil((totalMs * 1.3) / 60_000 / everyMin) * everyMin * 60_000;
  const past = Array.from({ length: PAST_DAYS }, (_, day) =>
    startsOn(PAST_DAYS - day, FROM).map(drive),
  ).flat();
  const replayed = startsOn(0, firstMs).map(drive);
  const km = measureLine(road.path).lengthM / 1000;
  console.log(
    `${code}: ${km.toFixed(1)} km, ${road.path.length} points, ${Math.round(totalMs / 60_000)} min, ` +
      `${replayed.length} trips, ${past.length} before`,
  );
  return {
    code,
    color,
    path: road.path,
    stops: places.map(([name], stop) => ({
      name,
      location: road.stops[stop],
      plannedOffsetS: Math.round(plan[stop]! / 60) * 60,
    })),
    past,
    replayed,
  };
});
const source = 'Simulated: invented lines and times. Roads: OpenStreetMap contributors, ODbL 1.0.';
writeFileSync(
  `${API}/demo/trips.json`,
  `${JSON.stringify({
    source,
    from: new Date(FROM).toISOString(),
    to: new Date(TO).toISOString(),
    routes,
  })}\n`,
);

/** The route that a new workspace can add, to have something to try. */
const [sample] = routes;
writeFileSync(
  `${API}/db/sample-route.json`,
  `${JSON.stringify(
    {
      _about: `Sample route for trying the app. Not a real bus service. ${source}`,
      name: 'Sample: ISBT to Rajpur',
      code: 'S1',
      color: '#0B6E4F',
      path: sample!.path,
      stops: sample!.stops.map(({ name, location }) => ({ name, location })),
    },
    null,
    1,
  )}\n`,
);
