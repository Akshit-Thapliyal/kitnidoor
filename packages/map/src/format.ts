import { ByteReader, ByteWriter } from './bytes.ts';
import type { Point } from './projection.ts';

/** What a line on the map is. The number is stored in the file, so never change the order. */
export const LINE_KINDS = [
  'trunk',
  'primary',
  'secondary',
  'tertiary',
  'street',
  'service',
  'path',
  'river',
  'stream',
  'rail',
] as const;
export type LineKind = (typeof LINE_KINDS)[number];

/** What a piece of land is. Also stored as a number, so never change the order. */
export const AREA_KINDS = [
  'park',
  'pitch',
  'campus',
  'hospital',
  'works',
  'military',
  'sand',
  'wetland',
  'water',
  'square',
] as const;
export type AreaKind = (typeof AREA_KINDS)[number];

export const NAME_KINDS = [
  'city',
  'suburb',
  'village',
  'road',
  'station',
  'busStation',
  'busStop',
  'hospital',
  'college',
  'sight',
  'peak',
  'river',
  'food',
  'shop',
  'school',
  'temple',
  'fuel',
  'bank',
  'hotel',
  'park',
  'office',
  'town',
  'sign',
] as const;
export type NameKind = (typeof NAME_KINDS)[number];

export interface MapLine {
  kind: LineKind;
  points: Point[];
  /** Traffic runs only from the first point to the last. */
  isOneWay?: boolean;
  isBridge?: boolean;
}
/** An outline, and the holes in it: an island in a lake. */
export interface Area {
  kind: AreaKind;
  rings: Point[][];
}
/** A road or river with a name or a number, for writing along it. */
export interface NamedWay {
  kind: LineKind;
  name: string;
  nameHi: string;
  /** The number on the signs, such as NH7. */
  ref: string;
  points: Point[];
}
export interface Building {
  heightM: number;
  ring: Point[];
}
export interface MapName {
  kind: NameKind;
  at: Point;
  name: string;
  /** Empty if OpenStreetMap has none. */
  nameHi: string;
  /** For roads, rivers and signs: their direction in degrees, against the clock from east. */
  angleDeg: number;
  /** 0 to 9: how well known the place is. Better known ones get their name first. */
  fame: number;
}
/** A house as a turned rectangle. Hundreds of thousands of these are drawn. */
export interface Box {
  at: Point;
  lengthM: number;
  widthM: number;
  /** Direction of the length, against the clock from east. 0 to 180. */
  angleDeg: number;
  heightM: number;
}
/** Square grid of heights around the middle of the map, row by row from the south-west corner. */
export interface Heights {
  halfSizeM: number;
  /** Points along each side. */
  size: number;
  metres: Float32Array;
}
/** Square picture with one byte for each pixel, south row first. */
export interface Grey {
  size: number;
  pixels: Uint8Array;
}
/** Square of yes or no, one bit for each, south row first. */
export interface Bits {
  size: number;
  bits: Uint8Array;
}
/** What one map file holds. Every file holds only some of these. */
export interface MapPart {
  /** Places in the file are written as steps from here. In metres from the middle of the map. */
  origin: Point;
  heights: Heights[];
  /** How bright the streets are at night. */
  glow: Grey | null;
  /** Which tiles with houses exist. */
  blocks: Bits | null;
  lines: MapLine[];
  areas: Area[];
  ways: NamedWay[];
  buildings: Building[];
  boxes: Box[];
  trees: Bits | null;
  names: MapName[];
}
export const emptyPart = (origin: Point = [0, 0]): MapPart => ({
  origin,
  heights: [],
  glow: null,
  blocks: null,
  lines: [],
  areas: [],
  ways: [],
  buildings: [],
  boxes: [],
  trees: null,
  names: [],
});
export const bitAt = ({ size, bits }: Bits, column: number, row: number): boolean => {
  const at = row * size + column;
  return (((bits[at >> 3] ?? 0) >> (at & 7)) & 1) === 1;
};
export function bitsOf(size: number, isSet: (column: number, row: number) => boolean): Bits {
  const bits = new Uint8Array(Math.ceil((size * size) / 8));
  for (let at = 0; at < size * size; at++) {
    if (isSet(at % size, Math.floor(at / size)))
      bits[at >> 3] = (bits[at >> 3] ?? 0) | (1 << (at & 7));
  }
  return { size, bits };
}

const MAGIC = 'KDM3';
const SECTIONS = {
  heights: 1,
  glow: 2,
  lines: 3,
  buildings: 4,
  names: 5,
  boxes: 6,
  trees: 7,
  blocks: 8,
  areas: 9,
  ways: 10,
} as const;
/** Half a metre is finer than the source, and makes most steps between points fit in one byte. */
const UNITS_PER_M = 2;
const HEIGHT_UNITS_PER_M = 2;
/** Houses are small, so they are written finer. */
const BOX_UNITS_PER_M = 8;
const RING_UNITS_PER_M = 4;
/** Above the kind of a line, in the same byte. */
const ONE_WAY = 32;
const BRIDGE = 64;

/** Each point is stored as the step from the point before it. */
class PointWriter {
  readonly #out: ByteWriter;
  readonly #perM: number;
  #last: [number, number];
  constructor(out: ByteWriter, [x, y]: Point, perM = UNITS_PER_M) {
    this.#out = out;
    this.#perM = perM;
    this.#last = [Math.round(x * perM), Math.round(y * perM)];
  }
  write([x, y]: Point): void {
    const next: [number, number] = [Math.round(x * this.#perM), Math.round(y * this.#perM)];
    this.#out.signed(next[0] - this.#last[0]);
    this.#out.signed(next[1] - this.#last[1]);
    this.#last = next;
  }
}
class PointReader {
  readonly #from: ByteReader;
  readonly #perM: number;
  #last: [number, number];
  constructor(from: ByteReader, [x, y]: Point, perM = UNITS_PER_M) {
    this.#from = from;
    this.#perM = perM;
    this.#last = [Math.round(x * perM), Math.round(y * perM)];
  }
  read(): Point {
    this.#last = [this.#last[0] + this.#from.signed(), this.#last[1] + this.#from.signed()];
    return [this.#last[0] / this.#perM, this.#last[1] / this.#perM];
  }
}

function writeSection(out: ByteWriter, id: number, write: (section: ByteWriter) => void): void {
  const section = new ByteWriter();
  write(section);
  out.byte(id);
  out.bytes(section.finish());
}

/** Our own map file. Sections with a length let an older app skip what it does not know. */
export function encodePart(part: MapPart): Uint8Array {
  const out = new ByteWriter();
  for (const letter of MAGIC) out.byte(letter.charCodeAt(0));
  const origin: Point = [Math.round(part.origin[0]), Math.round(part.origin[1])];
  out.signed(origin[0]);
  out.signed(origin[1]);

  const { glow, blocks, lines, areas, ways, buildings, boxes, trees, names } = part;
  for (const heights of part.heights) {
    writeSection(out, SECTIONS.heights, (section) => {
      section.unsigned(Math.round(heights.halfSizeM));
      section.unsigned(heights.size);
      const units = Int32Array.from(heights.metres, (m) => Math.round(m * HEIGHT_UNITS_PER_M));
      for (let at = 0; at < units.length; at++) {
        section.signed((units[at] ?? 0) - guessHeight(units, heights.size, at));
      }
    });
  }
  if (glow) {
    writeSection(out, SECTIONS.glow, (section) => {
      section.unsigned(glow.size);
      section.bytes(glow.pixels);
    });
  }
  for (const [id, bits] of [
    [SECTIONS.blocks, blocks],
    [SECTIONS.trees, trees],
  ] as const) {
    if (!bits) continue;
    writeSection(out, id, (section) => {
      section.unsigned(bits.size);
      section.bytes(bits.bits);
    });
  }
  if (lines.length > 0) {
    writeSection(out, SECTIONS.lines, (section) => {
      section.unsigned(lines.length);
      const points = new PointWriter(section, origin);
      for (const line of lines) {
        const flags = (line.isOneWay ? ONE_WAY : 0) + (line.isBridge ? BRIDGE : 0);
        section.byte(LINE_KINDS.indexOf(line.kind) + flags);
        section.unsigned(line.points.length);
        for (const point of line.points) points.write(point);
      }
    });
  }
  if (areas.length > 0) {
    writeSection(out, SECTIONS.areas, (section) => {
      section.unsigned(areas.length);
      const points = new PointWriter(section, origin);
      for (const { kind, rings } of areas) {
        section.byte(AREA_KINDS.indexOf(kind));
        section.unsigned(rings.length);
        for (const ring of rings) {
          section.unsigned(ring.length);
          for (const point of ring) points.write(point);
        }
      }
    });
  }
  if (ways.length > 0) {
    writeSection(out, SECTIONS.ways, (section) => {
      section.unsigned(ways.length);
      const points = new PointWriter(section, origin);
      for (const way of ways) {
        section.byte(LINE_KINDS.indexOf(way.kind));
        for (const text of [way.name, way.nameHi, way.ref]) section.text(text);
        section.unsigned(way.points.length);
        for (const point of way.points) points.write(point);
      }
    });
  }
  if (buildings.length > 0) {
    writeSection(out, SECTIONS.buildings, (section) => {
      section.unsigned(buildings.length);
      const points = new PointWriter(section, origin, RING_UNITS_PER_M);
      for (const { heightM, ring } of buildings) {
        section.unsigned(Math.round(heightM));
        section.unsigned(ring.length);
        for (const point of ring) points.write(point);
      }
    });
  }
  if (boxes.length > 0) {
    writeSection(out, SECTIONS.boxes, (section) => {
      section.unsigned(boxes.length);
      // One kind of number after the other. Similar numbers side by side pack better.
      for (const axis of [0, 1] as const) {
        let last = origin[axis] * BOX_UNITS_PER_M;
        for (const { at } of boxes) {
          const next = Math.round(at[axis] * BOX_UNITS_PER_M);
          section.signed(next - last);
          last = next;
        }
      }
      for (const { lengthM } of boxes) section.unsigned(Math.round(lengthM * 2));
      for (const { widthM } of boxes) section.unsigned(Math.round(widthM * 2));
      for (const { angleDeg } of boxes) section.byte(Math.round(angleDeg) % 180);
      for (const { heightM } of boxes) section.unsigned(Math.round(heightM));
    });
  }
  if (names.length > 0) {
    writeSection(out, SECTIONS.names, (section) => {
      section.unsigned(names.length);
      const points = new PointWriter(section, origin);
      for (const { kind, at, name, nameHi, angleDeg, fame } of names) {
        section.byte(NAME_KINDS.indexOf(kind));
        section.byte(fame);
        points.write(at);
        section.signed(Math.round(angleDeg));
        section.text(name);
        section.text(nameHi);
      }
    });
  }
  return out.finish();
}

/** The ground continues as its neighbours do. Only the difference from this guess is stored. */
function guessHeight(units: Int32Array, size: number, at: number): number {
  const hasLeft = at % size > 0;
  const below = units[at - size];
  const left = hasLeft ? units[at - 1] : undefined;
  if (below === undefined) return left ?? 0;
  if (left === undefined) return below;
  return left + below - (units[at - size - 1] ?? 0);
}

const kindAt = <T>(kinds: readonly T[], index: number): T => {
  const kind = kinds[index];
  if (kind === undefined) throw new RangeError(`The map file has an unknown kind: ${index}`);
  return kind;
};

export function decodePart(bytes: Uint8Array): MapPart {
  const from = new ByteReader(bytes);
  for (const letter of MAGIC) {
    if (from.byte() !== letter.charCodeAt(0)) throw new Error('This is not a map file');
  }
  const origin: Point = [from.signed(), from.signed()];
  const part = emptyPart(origin);
  while (!from.isAtEnd) {
    const id = from.byte();
    const section = new ByteReader(from.bytes());
    const many = <T>(count: number, read: () => T): T[] => Array.from({ length: count }, read);
    const points = new PointReader(section, origin);
    if (id === SECTIONS.heights) {
      const halfSizeM = section.unsigned();
      const size = section.unsigned();
      const units = new Int32Array(size * size);
      for (let at = 0; at < units.length; at++) {
        units[at] = guessHeight(units, size, at) + section.signed();
      }
      const metres = Float32Array.from(units, (unit) => unit / HEIGHT_UNITS_PER_M);
      part.heights.push({ halfSizeM, size, metres });
    } else if (id === SECTIONS.glow) {
      part.glow = { size: section.unsigned(), pixels: section.bytes() };
    } else if (id === SECTIONS.blocks) {
      part.blocks = { size: section.unsigned(), bits: section.bytes() };
    } else if (id === SECTIONS.trees) {
      part.trees = { size: section.unsigned(), bits: section.bytes() };
    } else if (id === SECTIONS.lines) {
      part.lines = many(section.unsigned(), () => {
        const byte = section.byte();
        return {
          kind: kindAt(LINE_KINDS, byte & (ONE_WAY - 1)),
          isOneWay: (byte & ONE_WAY) > 0,
          isBridge: (byte & BRIDGE) > 0,
          points: many(section.unsigned(), () => points.read()),
        };
      });
    } else if (id === SECTIONS.areas) {
      part.areas = many(section.unsigned(), () => ({
        kind: kindAt(AREA_KINDS, section.byte()),
        rings: many(section.unsigned(), () => many(section.unsigned(), () => points.read())),
      }));
    } else if (id === SECTIONS.ways) {
      part.ways = many(section.unsigned(), () => ({
        kind: kindAt(LINE_KINDS, section.byte()),
        name: section.text(),
        nameHi: section.text(),
        ref: section.text(),
        points: many(section.unsigned(), () => points.read()),
      }));
    } else if (id === SECTIONS.buildings) {
      const corners = new PointReader(section, origin, RING_UNITS_PER_M);
      part.buildings = many(section.unsigned(), () => ({
        heightM: section.unsigned(),
        ring: many(section.unsigned(), () => corners.read()),
      }));
    } else if (id === SECTIONS.boxes) {
      const count = section.unsigned();
      const along = (start: number) => {
        let last = start * BOX_UNITS_PER_M;
        return many(count, () => (last += section.signed()) / BOX_UNITS_PER_M);
      };
      const [xs, ys] = [along(origin[0]), along(origin[1])];
      const lengths = many(count, () => section.unsigned() / 2);
      const widths = many(count, () => section.unsigned() / 2);
      const angles = many(count, () => section.byte());
      part.boxes = xs.map((x, index) => ({
        at: [x, ys[index] ?? 0],
        lengthM: lengths[index] ?? 0,
        widthM: widths[index] ?? 0,
        angleDeg: angles[index] ?? 0,
        heightM: section.unsigned(),
      }));
    } else if (id === SECTIONS.names) {
      part.names = many(section.unsigned(), () => ({
        kind: kindAt(NAME_KINDS, section.byte()),
        fame: section.byte(),
        at: points.read(),
        angleDeg: section.signed(),
        name: section.text(),
        nameHi: section.text(),
      }));
    }
  }
  return part;
}
