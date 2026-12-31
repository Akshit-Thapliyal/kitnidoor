import { positionAt } from './line.ts';
import type { Point } from '@kitnidoor/map';
import type { Network } from '@kitnidoor/routing';
import type { FoundRoute } from './discover.ts';
import type { VehicleKind } from './trace.ts';

/** A route as everybody sees it. Nothing in it says who rode, or when a single ride was. */
export interface PublicRoute {
  id: string;
  kind: VehicleKind;
  name: string;
  /** Longitude and latitude. */
  line: [number, number][];
  lengthM: number;
  rides: number;
  waitS: number | null;
  seenS: [number, number];
  stops: {
    at: [number, number];
    /** Which point of the line it is. */
    index: number;
    afterS: number;
    riders: number;
    halts: number;
  }[];
}

/** Bends smaller than this cannot be seen, and would only make the answer longer. */
const FLAT_M = 2.5;

export function publish(
  net: Network,
  routes: readonly FoundRoute[],
  toLngLat: (x: number, y: number) => [number, number],
): PublicRoute[] {
  const rounded = ([x, y]: Point): [number, number] => {
    const [lng, lat] = toLngLat(x, y);
    return [Number(lng.toFixed(5)), Number(lat.toFixed(5))];
  };
  return routes.map(({ ways, kind, name, rides, stops, timesS, waitS, seenS }) => {
    const whole: Point[] = [];
    for (const way of ways) whole.push(...net.shapeOf(way).slice(whole.length > 0 ? 1 : 0));
    const [firstM, lastM] = [stops[0]!.atM, stops.at(-1)!.atM];
    const { at, between } = positionAt(whole);
    // Simplified from stop to stop, so that every stop is a point of the line.
    const line: Point[] = [at(firstM)];
    const indexes = [0];
    for (const [place, { atM }] of stops.slice(1).entries()) {
      line.push(...simplified(between(stops[place]!.atM, atM), FLAT_M).slice(1));
      indexes.push(line.length - 1);
    }
    return {
      // The same roads keep the same name when more rides arrive.
      id: `${kind}-${ways[0]!.toString(36)}-${ways.at(-1)!.toString(36)}-${ways.length.toString(36)}`,
      kind,
      name,
      line: line.map(rounded),
      lengthM: Math.round(lastM - firstM),
      rides,
      waitS: waitS === null ? null : Math.round(waitS),
      // To the quarter of an hour, so that no single ride can be recognised.
      seenS: [Math.floor(seenS[0] / 900) * 900, Math.ceil(seenS[1] / 900) * 900],
      stops: stops.map(({ riders, halts }, place) => ({
        at: rounded(line[indexes[place]!]!),
        index: indexes[place]!,
        afterS: timesS[place]!,
        riders,
        halts,
      })),
    };
  });
}

/** Leaves out points that lie almost on the line between their neighbours (Douglas and Peucker). */
export function simplified(line: readonly Point[], mostM: number): Point[] {
  const keep = new Uint8Array(line.length);
  keep[0] = keep[line.length - 1] = 1;
  const open: [number, number][] = [[0, line.length - 1]];
  for (let part = open.pop(); part; part = open.pop()) {
    const [from, to] = part;
    const [[ax, ay], [bx, by]] = [line[from]!, line[to]!];
    const [dx, dy] = [bx - ax, by - ay];
    const square = dx * dx + dy * dy;
    let [furthest, index] = [mostM, -1];
    for (let at = from + 1; at < to; at++) {
      const [px, py] = line[at]!;
      const share =
        square > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / square)) : 0;
      const awayM = Math.hypot(px - ax - dx * share, py - ay - dy * share);
      if (awayM > furthest) [furthest, index] = [awayM, at];
    }
    if (index < 0) continue;
    keep[index] = 1;
    open.push([from, index], [index, to]);
  }
  return line.filter((_, index) => keep[index]);
}
