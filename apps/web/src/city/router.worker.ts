/**
 * Finds ways and matches rides in the background, so that the map stays smooth. The road network
 * is loaded once, when it is first needed. Where people go never leaves the browser.
 */
import type { Point } from '@kitnidoor/map';
import {
  costsFor,
  lineOf,
  Matcher,
  Network,
  randomFrom,
  RoadIndex,
  rideAlong,
  Router,
  routesBetween,
  type Costs,
  type Fix,
  type Mode,
  type NoRoute,
  type Route,
} from '@kitnidoor/routing';
import { Planner, type Leg, type PlanRoute } from '@kitnidoor/transit';
import { UsualTraffic, type BusyRoads, type CityWay, type TrafficText } from './usualTraffic.ts';

export type Task =
  | { kind: 'ways'; from: Point; to: Point; by: Mode; hour: number; traffic: TrafficText | null }
  /** One line along the roads through all these places. */
  | { kind: 'through'; places: Point[] }
  | { kind: 'traffic'; hour: number; traffic: TrafficText }
  /** Trips by bus and Vikram. `routes` are the ones that are shown on the map. */
  | { kind: 'trips'; from: Point; to: Point; nowS: number; routes: PlanRoute[] }
  | { kind: 'match'; fixes: Fix[] }
  /** A SIMULATED ride between two places, for trying the page without a bus. */
  | { kind: 'simulate'; from: Point; to: Point };
/** A ride on the roads. There are several lines if the phone was silent in between. */
export interface CleanRide {
  lines: Point[][];
  /** Places on the roads with their times, ready to be shared. */
  places: { at: Point; timeS: number }[];
  lengthM: number;
}
export type TripLeg =
  (Extract<Leg, { kind: 'walk' }> & { line: Point[] }) | Extract<Leg, { kind: 'ride' }>;
export interface CityTrip {
  legs: TripLeg[];
  /** Seconds since midnight. */
  departS: number;
  arriveS: number;
}
export interface Results {
  ways: CityWay[] | NoRoute;
  traffic: BusyRoads[];
  through: Point[];
  trips: CityTrip[];
  match: CleanRide;
  simulate: Fix[];
}
export interface Question {
  id: number;
  url: string;
  task: Task;
}
export type Answer =
  { id: number; result: Results[keyof Results] } | { id: number; problem: string };

interface Engine {
  router: Router;
  index: RoadIndex;
  costs: (mode: Mode) => Costs;
  matcher: Matcher;
  /** Kept while the content stays the same, because its costs are worked out once. */
  trafficOf: (text: TrafficText) => UsualTraffic;
}
let engine: Promise<Engine> | null = null;

async function start(url: string): Promise<Engine> {
  const response = await fetch(url);
  if (!response.ok || !response.body) throw new Error(`The roads answered ${response.status}`);
  const unpacked = response.body.pipeThrough(new DecompressionStream('gzip'));
  const net = new Network(new Uint8Array(await new Response(unpacked).arrayBuffer()));
  const index = new RoadIndex(net);
  const known = new Map<Mode, Costs>();
  const costs = (mode: Mode) => {
    const found = known.get(mode) ?? costsFor(net, mode);
    known.set(mode, found);
    return found;
  };
  let traffic: UsualTraffic | null = null;
  const trafficOf = (text: TrafficText) => {
    if (traffic?.key !== text.key) traffic = new UsualTraffic(net, text);
    return traffic;
  };
  const matcher = new Matcher(net, index, costs('car'));
  return { router: new Router(net), index, costs, matcher, trafficOf };
}

const routesOrNone = (found: Route[] | NoRoute) => (Array.isArray(found) ? found : []);

function solve(engine: Engine, task: Task): Results[keyof Results] {
  const { router, index, costs, matcher, trafficOf } = engine;
  const { net } = router;
  if (task.kind === 'ways') {
    const { by, from, to, hour } = task;
    const traffic = task.traffic && trafficOf(task.traffic);
    const now = traffic && by !== 'foot' ? traffic.costsAt(by, hour) : costs(by);
    const routes = routesBetween(router, index, now, from, to);
    if (!Array.isArray(routes)) return routes;
    return routes.map(
      (route): CityWay =>
        traffic?.describe(route, by, hour) ?? { ...route, slow: [], byHour: null, knownShare: 0 },
    );
  }
  if (task.kind === 'through') {
    const line: Point[] = [];
    for (const [at, to] of task.places.entries()) {
      const from = task.places[at - 1];
      if (!from) continue;
      const [way] = routesOrNone(routesBetween(router, index, costs('car'), from, to, 1));
      if (!way) return [];
      line.push(...(line.length > 0 ? way.line.slice(1) : way.line));
    }
    return line;
  }
  if (task.kind === 'traffic') return trafficOf(task.traffic).roadsAt(task.hour);
  if (task.kind === 'trips') {
    const found = new Planner(task.routes).trips(task.from, task.to, task.nowS);
    // The planner guesses walks from straight lines. The chosen ones are looked up on the streets.
    const trips = found.map(({ legs, departS, arriveS }): CityTrip => {
      let lateS = 0;
      const real = legs.map((leg): TripLeg => {
        if (leg.kind === 'ride') return leg;
        const ways = routesBetween(router, index, costs('foot'), leg.from, leg.to, 1);
        const way = Array.isArray(ways) ? ways[0] : undefined;
        if (!way) return { ...leg, line: [leg.from, leg.to] };
        lateS += way.seconds - leg.seconds;
        const line = [leg.from, ...way.line, leg.to];
        return { ...leg, seconds: way.seconds, lengthM: way.lengthM, line };
      });
      return { legs: real, departS, arriveS: arriveS + lateS };
    });
    return trips.sort((a, b) => a.arriveS - b.arriveS);
  }
  if (task.kind === 'match') {
    const pieces = matcher.match(task.fixes);
    return {
      lines: pieces.map(({ path }) => lineOf(net, path)),
      places: pieces.flatMap(({ placed }) => placed.map(({ at, timeS }) => ({ at, timeS }))),
      lengthM: pieces.reduce((sum, { placed }) => sum + (placed.at(-1)?.drivenM ?? 0), 0),
    };
  }
  const isOpen = () => true;
  const path = router.find(
    costs('car'),
    index.around(task.from, isOpen),
    index.around(task.to, isOpen),
  );
  if (!path) return [];
  const phone = { everyS: 5, errorM: 14 };
  return rideAlong(net, costs('car'), path, phone, randomFrom(Date.now())).fixes;
}

self.onmessage = async ({ data }: MessageEvent<Question>) => {
  let reply: Answer;
  try {
    engine ??= start(data.url);
    reply = { id: data.id, result: solve(await engine, data.task) };
  } catch (error) {
    // The next question loads the roads again.
    engine = null;
    reply = { id: data.id, problem: String(error) };
  }
  self.postMessage(reply);
};
