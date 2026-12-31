import type { Point } from '@kitnidoor/map';
import type { Network } from './network.ts';

const CELL_M = 200;
/** Further than this from every road, there is no sensible start. */
const FURTHEST_M = 3000;

const BESIDE_M = 30;

/** A place on a road. */
export interface OnRoad {
  road: number;
  at: Point;
  /** Metres from the start of the road, in its forward direction. */
  alongM: number;
  /** Metres from the place that was asked for. */
  awayM: number;
}

/** Finds roads near a place. Every square of 200 m knows the roads that cross it. */
export class RoadIndex {
  readonly #net: Network;
  readonly #cells = new Map<number, number[]>();

  constructor(net: Network) {
    this.#net = net;
    for (let road = 0; road < net.roadCount; road++) {
      let last = NaN;
      const add = (x: number, y: number) => {
        const cell = cellOf(Math.floor(x / CELL_M), Math.floor(y / CELL_M));
        if (cell === last) return;
        last = cell;
        const members = this.#cells.get(cell);
        if (!members) this.#cells.set(cell, [road]);
        else if (members.at(-1) !== road) members.push(road);
      };
      for (let at = net.shapeAt[road]!; at < net.shapeAt[road + 1]! - 1; at++) {
        const [ax, ay, bx, by] = net.shapes.subarray(at * 2, at * 2 + 4) as unknown as number[];
        const pieces = Math.ceil(Math.hypot(bx! - ax!, by! - ay!) / (CELL_M / 4)) || 1;
        for (let piece = 0; piece <= pieces; piece++) {
          add(ax! + ((bx! - ax!) * piece) / pieces, ay! + ((by! - ay!) * piece) / pieces);
        }
      }
    }
  }

  /** The closest place on every road within a distance, the nearest road first. */
  within(place: Point, reachM: number, isOpen: (road: number) => boolean): OnRoad[] {
    const found = new Map<number, OnRoad>();
    const cell = (value: number) => Math.floor(value / CELL_M);
    for (let y = cell(place[1] - reachM); y <= cell(place[1] + reachM); y++) {
      for (let x = cell(place[0] - reachM); x <= cell(place[0] + reachM); x++) {
        for (const road of this.#cells.get(cellOf(x, y)) ?? []) {
          if (found.has(road) || !isOpen(road)) continue;
          const on = closestOn(this.#net, road, place);
          if (on.awayM <= reachM) found.set(road, on);
        }
      }
    }
    return [...found.values()].sort((a, b) => a.awayM - b.awayM);
  }

  /** The nearest road and others just behind it, such as the far side of a divided road. */
  around(place: Point, isOpen: (road: number) => boolean): OnRoad[] {
    const nearest = this.nearest(place, isOpen);
    if (!nearest) return [];
    return this.within(place, nearest.awayM + BESIDE_M, isOpen).slice(0, 6);
  }

  nearest(place: Point, isOpen: (road: number) => boolean): OnRoad | null {
    for (let reachM = 80; reachM <= FURTHEST_M; reachM *= 3) {
      const [first] = this.within(place, reachM, isOpen);
      if (first) return first;
    }
    return null;
  }
}

const cellOf = (x: number, y: number) => (y + 5000) * 10_000 + x + 5000;

export function closestOn(net: Network, road: number, [px, py]: Point): OnRoad {
  let best: OnRoad = { road, at: [0, 0], alongM: 0, awayM: Infinity };
  let passedM = 0;
  for (let at = net.shapeAt[road]!; at < net.shapeAt[road + 1]! - 1; at++) {
    const [ax, ay] = [net.shapes[at * 2]!, net.shapes[at * 2 + 1]!];
    const [dx, dy] = [net.shapes[at * 2 + 2]! - ax, net.shapes[at * 2 + 3]! - ay];
    const lengthM = Math.hypot(dx, dy);
    const share =
      lengthM > 0 ? Math.min(1, Math.max(0, ((px - ax) * dx + (py - ay) * dy) / lengthM ** 2)) : 0;
    const [x, y] = [ax + dx * share, ay + dy * share];
    const awayM = Math.hypot(px - x, py - y);
    if (awayM < best.awayM) best = { road, at: [x, y], alongM: passedM + lengthM * share, awayM };
    passedM += lengthM;
  }
  return best;
}
