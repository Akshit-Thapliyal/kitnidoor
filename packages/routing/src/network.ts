import { ByteReader, ByteWriter, type Point } from '@kitnidoor/map';

/** The number is stored in the file, so never change the order. */
export const ROAD_KINDS = [
  'motorway',
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'lane',
  'residential',
  'living',
  'service',
  'track',
  'path',
  'steps',
] as const;
export type RoadKind = (typeof ROAD_KINDS)[number];

/** What a road allows. One bit each. */
export const ALLOWS = {
  wheelsForward: 1,
  wheelsBackward: 2,
  foot: 4,
  roundabout: 8,
  rough: 16,
  bridge: 32,
} as const;

/** A piece of road from one junction to the next. */
export interface Road {
  from: number;
  to: number;
  kind: RoadKind;
  /** Sum of `ALLOWS`. */
  allows: number;
  /** Which of the names. 0 is a road without a name. */
  name: number;
  /** How much it rises and falls on the way, in metres. */
  climbM: number;
  dropM: number;
  /** How built-up the place is: 0 is open country, 15 the densest part of the city. */
  town: number;
  /** From the first junction to the last, both included. */
  shape: Point[];
}
export interface RoadName {
  name: string;
  /** Empty if OpenStreetMap has none. */
  nameHi: string;
}
export interface RoadSource {
  junctions: Point[];
  roads: Road[];
  names: RoadName[];
}

const MAGIC = 'KDR1';
const UNITS_PER_M = 2;
const units = (m: number) => Math.round(m * UNITS_PER_M);

/** Our own road file. Junctions and shapes are steps from the point before, which are small. */
export function encodeRoads({ junctions, roads, names }: RoadSource): Uint8Array {
  const out = new ByteWriter();
  for (const letter of MAGIC) out.byte(letter.charCodeAt(0));
  out.unsigned(names.length);
  for (const { name, nameHi } of names) {
    out.text(name);
    out.text(nameHi);
  }
  out.unsigned(junctions.length);
  let last: Point = [0, 0];
  const step = ([x, y]: Point) => {
    out.signed(units(x) - units(last[0]));
    out.signed(units(y) - units(last[1]));
    last = [x, y];
  };
  for (const junction of junctions) step(junction);
  out.unsigned(roads.length);
  let lastFrom = 0;
  for (const road of roads) {
    out.signed(road.from - lastFrom);
    out.signed(road.to - road.from);
    lastFrom = road.from;
    out.byte(ROAD_KINDS.indexOf(road.kind) * 16 + road.town);
    out.byte(road.allows);
    out.unsigned(road.name);
    out.unsigned(Math.round(road.climbM));
    out.unsigned(Math.round(road.dropM));
    out.unsigned(road.shape.length - 2);
    last = road.shape[0] ?? [0, 0];
    for (const point of road.shape.slice(1, -1)) step(point);
  }
  return out.finish();
}

const directionDeg = (dx: number, dy: number) => (Math.atan2(dx, dy) * 180) / Math.PI;
/** From one direction to another, -180 to 180. Positive turns to the right. */
export const turnDeg = (from: number, to: number) =>
  ((((to - from + 540) % 360) + 360) % 360) - 180;

/**
 * The road network, ready for searching. Everything is in flat lists of numbers, because a search
 * looks at a hundred thousand of them. Each road can be driven in two directions, so there are two
 * ways: way = road * 2 against way = road * 2 + 1. `way ^ 1` is the same road the other way.
 */
export class Network {
  readonly names: readonly RoadName[];
  readonly junctionCount: number;
  readonly roadCount: number;
  /** Junctions, x and y after each other. */
  readonly junctions: Float32Array;
  /** Where each way starts and ends. */
  readonly tail: Uint32Array;
  readonly head: Uint32Array;
  readonly kind: Uint8Array;
  readonly town: Uint8Array;
  readonly allows: Uint8Array;
  readonly name: Uint16Array;
  readonly climbM: Float32Array;
  readonly dropM: Float32Array;
  readonly lengthM: Float32Array;
  /** How much the road bends in all, in degrees. */
  readonly bendDeg: Float32Array;
  /** Compass direction in which each way starts and ends. */
  readonly startDeg: Float32Array;
  readonly endDeg: Float32Array;
  /** Shape points of road r: from `shapeAt[r]` to `shapeAt[r + 1]`, x and y after each other. */
  readonly shapes: Float32Array;
  readonly shapeAt: Uint32Array;
  /** Ways that leave junction j: `leaving[leavingAt[j]]` to `leaving[leavingAt[j + 1] - 1]`. */
  readonly leaving: Uint32Array;
  readonly leavingAt: Uint32Array;

  constructor(bytes: Uint8Array) {
    const from = new ByteReader(bytes);
    for (const letter of MAGIC) {
      if (from.byte() !== letter.charCodeAt(0)) throw new Error('This is not a road file');
    }
    this.names = Array.from({ length: from.unsigned() }, () => ({
      name: from.text(),
      nameHi: from.text(),
    }));
    let [x, y] = [0, 0];
    const step = () => {
      x += from.signed();
      y += from.signed();
    };
    this.junctionCount = from.unsigned();
    this.junctions = new Float32Array(this.junctionCount * 2);
    for (let at = 0; at < this.junctionCount; at++) {
      step();
      this.junctions.set([x / UNITS_PER_M, y / UNITS_PER_M], at * 2);
    }
    const count = from.unsigned();
    this.roadCount = count;
    this.tail = new Uint32Array(count * 2);
    this.head = new Uint32Array(count * 2);
    this.kind = new Uint8Array(count);
    this.town = new Uint8Array(count);
    this.allows = new Uint8Array(count);
    this.name = new Uint16Array(count);
    this.climbM = new Float32Array(count);
    this.dropM = new Float32Array(count);
    this.lengthM = new Float32Array(count);
    this.bendDeg = new Float32Array(count);
    this.startDeg = new Float32Array(count * 2);
    this.endDeg = new Float32Array(count * 2);
    this.shapeAt = new Uint32Array(count + 1);
    const shapes: number[] = [];
    let junction = 0;
    for (let road = 0; road < count; road++) {
      junction += from.signed();
      const to = junction + from.signed();
      if (junction < 0 || to < 0 || Math.max(junction, to) >= this.junctionCount) {
        throw new RangeError('The road file names a junction that does not exist');
      }
      this.tail.set([junction, to], road * 2);
      this.head.set([to, junction], road * 2);
      const kindAndTown = from.byte();
      this.kind[road] = kindAndTown >> 4;
      this.town[road] = kindAndTown & 15;
      this.allows[road] = from.byte();
      this.name[road] = from.unsigned();
      this.climbM[road] = from.unsigned();
      this.dropM[road] = from.unsigned();
      this.shapeAt[road] = shapes.length / 2;
      const [startX, startY] = this.junctionAt(junction);
      shapes.push(startX, startY);
      [x, y] = [startX * UNITS_PER_M, startY * UNITS_PER_M];
      for (let left = from.unsigned(); left > 0; left--) {
        step();
        shapes.push(x / UNITS_PER_M, y / UNITS_PER_M);
      }
      shapes.push(...this.junctionAt(to));
    }
    this.shapeAt[count] = shapes.length / 2;
    this.shapes = Float32Array.from(shapes);
    for (let road = 0; road < count; road++) this.#measure(road);

    this.leavingAt = new Uint32Array(this.junctionCount + 1);
    for (const junctionAt of this.tail) this.leavingAt[junctionAt + 1]!++;
    for (let at = 0; at < this.junctionCount; at++) this.leavingAt[at + 1]! += this.leavingAt[at]!;
    this.leaving = new Uint32Array(count * 2);
    const next = this.leavingAt.slice();
    for (const [way, junctionAt] of this.tail.entries()) this.leaving[next[junctionAt]!++] = way;
  }

  #measure(road: number): void {
    const points = this.shapeOf(road * 2);
    let bend = 0;
    let length = 0;
    let before: number | null = null;
    let first = 0;
    for (const [index, to] of points.slice(1).entries()) {
      const from = points[index] ?? to;
      const stepM = Math.hypot(to[0] - from[0], to[1] - from[1]);
      length += stepM;
      if (stepM < 0.5) continue;
      const direction = directionDeg(to[0] - from[0], to[1] - from[1]);
      if (before === null) first = direction;
      else bend += Math.abs(turnDeg(before, direction));
      before = direction;
    }
    const last = before ?? 0;
    this.lengthM[road] = Math.max(0.5, length);
    this.bendDeg[road] = bend;
    this.startDeg.set([first, last + 180], road * 2);
    this.endDeg.set([last, first + 180], road * 2);
  }

  junctionAt(junction: number): Point {
    return [this.junctions[junction * 2] ?? 0, this.junctions[junction * 2 + 1] ?? 0];
  }

  /** The points of a way, in its own direction. */
  shapeOf(way: number): Point[] {
    const road = way >> 1;
    const points: Point[] = [];
    for (let at = this.shapeAt[road] ?? 0; at < (this.shapeAt[road + 1] ?? 0); at++) {
      points.push([this.shapes[at * 2] ?? 0, this.shapes[at * 2 + 1] ?? 0]);
    }
    return way & 1 ? points.reverse() : points;
  }

  /** How many roads meet here. At two, there is nothing to decide. */
  roadsAt(junction: number): number {
    return (this.leavingAt[junction + 1] ?? 0) - (this.leavingAt[junction] ?? 0);
  }
}
