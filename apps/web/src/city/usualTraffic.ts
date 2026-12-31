import type { Point } from '@kitnidoor/map';
import {
  costsFor,
  secondsOf,
  type Costs,
  type Mode,
  type Network,
  type Route,
} from '@kitnidoor/routing';
import { paceFromText, type RoadPace } from '@kitnidoor/transit';

/** Usual traffic as it comes from the server. The key changes whenever the content does. */
export interface TrafficText {
  key: string;
  ways: readonly (readonly [way: number, text: string])[];
}
/** 0 is clear, 1 slow, 2 very slow, against the calm hours of the same road. */
export type Busy = 0 | 1 | 2;
export interface BusyRoads {
  busy: Busy;
  lines: Point[][];
}
/** A way through the city, and what the usual traffic does to it. */
export interface CityWay extends Route {
  /** Its slow parts at the asked hour. */
  slow: BusyRoads[];
  /** Seconds when leaving at each hour of the day. Null if no ride was ever on it. */
  byHour: number[] | null;
  /** The part of its length for which rides have shown the traffic at this hour. */
  knownShare: number;
}

const SLOW_FROM = 1.25;
const VERY_SLOW_FROM = 1.6;
/** India drives on the left. Each direction is moved to its side, so that both can be seen. */
const SIDE_M = 3.2;
/** A scooter passes a part of the queue. This is an estimate: rides are on buses. */
const SCOOTER_FEELS = 0.6;
const HOURS = Array.from({ length: 24 }, (_, hour) => hour);

/** Knows how slow every recorded road is at every hour. Lives in the background worker. */
export class UsualTraffic {
  readonly #net: Network;
  readonly #paces: ReadonlyMap<number, RoadPace>;
  readonly #costs = new Map<string, Costs>();
  readonly key: string;

  constructor(net: Network, { key, ways }: TrafficText) {
    this.#net = net;
    this.key = key;
    this.#paces = new Map(ways.map(([way, text]) => [way, paceFromText(way, text)]));
  }

  costsAt(mode: Mode, hour: number): Costs {
    const name = `${mode} ${hour}`;
    const known = this.#costs.get(name);
    if (known) return known;
    const paces = new Float32Array(this.#net.roadCount * 2).fill(1);
    for (const [way, { byHour }] of this.#paces) {
      const pace = byHour[hour] ?? 1;
      paces[way] = mode === 'scooter' && pace > 1 ? 1 + (pace - 1) * SCOOTER_FEELS : pace;
    }
    const costs = costsFor(this.#net, mode, paces);
    this.#costs.set(name, costs);
    return costs;
  }

  /** Null where no rides show this hour. */
  busyAt(way: number, hour: number): Busy | null {
    const pace = this.#paces.get(way);
    const now = pace?.byHour[hour];
    if (!pace || now === null || now === undefined) return null;
    const slower = now / pace.calm;
    return slower >= VERY_SLOW_FROM ? 2 : slower >= SLOW_FROM ? 1 : 0;
  }

  /** All roads that rides have shown, by how slow they usually are at this hour. */
  roadsAt(hour: number): BusyRoads[] {
    const net = this.#net;
    const clear = costsFor(net, 'car');
    return this.#group([...this.#paces.keys()], hour, (way) => {
      const isBothWays = clear.ways[way ^ 1]! < Infinity;
      return isBothWays ? movedLeft(net.shapeOf(way), SIDE_M) : net.shapeOf(way);
    });
  }

  describe(route: Route, mode: Mode, hour: number): CityWay {
    const net = this.#net;
    const { ways } = route.path;
    const lengthOf = (way: number) => net.lengthM[way >> 1] ?? 0;
    const whole = ways.reduce((sum, way) => sum + lengthOf(way), 0);
    const knownM = ways
      .filter((way) => this.busyAt(way, hour) !== null)
      .reduce((sum, way) => sum + lengthOf(way), 0);
    const isKnown = mode !== 'foot' && ways.some((way) => this.#paces.has(way));
    // The first and last road are only driven in part, so they keep their colour.
    const slow = this.#group(ways.slice(1, -1), hour, (way) => net.shapeOf(way));
    return {
      ...route,
      slow: isKnown ? slow.filter(({ busy }) => busy > 0) : [],
      byHour: isKnown
        ? HOURS.map((each) => secondsOf(net, this.costsAt(mode, each), route.path))
        : null,
      knownShare: isKnown ? knownM / Math.max(1, whole) : 0,
    };
  }

  #group(ways: readonly number[], hour: number, shapeOf: (way: number) => Point[]): BusyRoads[] {
    const lines: Record<Busy, Point[][]> = { 0: [], 1: [], 2: [] };
    for (const way of ways) {
      const busy = this.busyAt(way, hour);
      if (busy !== null) lines[busy].push(shapeOf(way));
    }
    return ([0, 1, 2] as const).map((busy) => ({ busy, lines: lines[busy] }));
  }
}

export function movedLeft(line: readonly Point[], byM: number): Point[] {
  return line.map(([x, y], index) => {
    const [from, to] = [line[index - 1] ?? line[index]!, line[index + 1] ?? line[index]!];
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const lengthM = Math.max(0.01, Math.hypot(dx, dy));
    return [x - (dy / lengthM) * byM, y + (dx / lengthM) * byM];
  });
}
