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
] as const;
export type NameKind = (typeof NAME_KINDS)[number];

export interface MapLine {
  kind: LineKind;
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
  /** For roads and rivers: their direction in degrees, against the clock from east. */
  angleDeg: number;
}
/** Square grid of heights, row by row from the south-west corner. */
export interface Heights {
  /** Points along each side. */
  size: number;
  metres: Float32Array;
}
/** Square picture of what covers the ground, four bytes per pixel, south row first. */
export interface Cover {
  size: number;
  /** Forest, grass and fields, water, and how built-up it is. 0 to 255 each. */
  pixels: Uint8Array;
}
export interface City {
  center: { lng: number; lat: number };
  /** From the middle to each edge. */
  halfSizeM: number;
  heights: Heights | null;
  cover: Cover | null;
  lines: MapLine[];
  buildings: Building[];
  names: MapName[];
}

const MAGIC = 'KDM1';
const SECTIONS = { heights: 1, cover: 2, lines: 3, buildings: 4, names: 5 } as const;
/** Half a metre is finer than the source, and makes most steps between points fit in one byte. */
const UNITS_PER_M = 2;
const HEIGHT_UNITS_PER_M = 2;
const DEGREE_UNITS = 1e6;

/** Each point is stored as the step from the point before it. */
class PointWriter {
  readonly #out: ByteWriter;
  #last: [number, number] = [0, 0];
  constructor(out: ByteWriter) {
    this.#out = out;
  }
  write([x, y]: Point): void {
    const next: [number, number] = [Math.round(x * UNITS_PER_M), Math.round(y * UNITS_PER_M)];
    this.#out.signed(next[0] - this.#last[0]);
    this.#out.signed(next[1] - this.#last[1]);
    this.#last = next;
  }
}
class PointReader {
  readonly #from: ByteReader;
  #last: [number, number] = [0, 0];
  constructor(from: ByteReader) {
    this.#from = from;
  }
  read(): Point {
    this.#last = [this.#last[0] + this.#from.signed(), this.#last[1] + this.#from.signed()];
    return [this.#last[0] / UNITS_PER_M, this.#last[1] / UNITS_PER_M];
  }
}

function writeSection(out: ByteWriter, id: number, write: (section: ByteWriter) => void): void {
  const section = new ByteWriter();
  write(section);
  out.byte(id);
  out.bytes(section.finish());
}

/** Our own map file. Sections with a length let an older app skip what it does not know. */
export function encodeCity(city: City): Uint8Array {
  const out = new ByteWriter();
  for (const letter of MAGIC) out.byte(letter.charCodeAt(0));
  out.signed(Math.round(city.center.lng * DEGREE_UNITS));
  out.signed(Math.round(city.center.lat * DEGREE_UNITS));
  out.unsigned(Math.round(city.halfSizeM));

  const { heights, cover, lines, buildings, names } = city;
  if (heights) {
    writeSection(out, SECTIONS.heights, (section) => {
      section.unsigned(heights.size);
      const units = Int32Array.from(heights.metres, (m) => Math.round(m * HEIGHT_UNITS_PER_M));
      for (let at = 0; at < units.length; at++) {
        section.signed((units[at] ?? 0) - guessHeight(units, heights.size, at));
      }
    });
  }
  if (cover) {
    writeSection(out, SECTIONS.cover, (section) => {
      section.unsigned(cover.size);
      section.bytes(cover.pixels);
    });
  }
  if (lines.length > 0) {
    writeSection(out, SECTIONS.lines, (section) => {
      section.unsigned(lines.length);
      const points = new PointWriter(section);
      for (const line of lines) {
        section.byte(LINE_KINDS.indexOf(line.kind));
        section.unsigned(line.points.length);
        for (const point of line.points) points.write(point);
      }
    });
  }
  if (buildings.length > 0) {
    writeSection(out, SECTIONS.buildings, (section) => {
      section.unsigned(buildings.length);
      const points = new PointWriter(section);
      for (const { heightM, ring } of buildings) {
        section.unsigned(Math.round(heightM));
        section.unsigned(ring.length);
        for (const point of ring) points.write(point);
      }
    });
  }
  if (names.length > 0) {
    writeSection(out, SECTIONS.names, (section) => {
      section.unsigned(names.length);
      const points = new PointWriter(section);
      for (const { kind, at, name, nameHi, angleDeg } of names) {
        section.byte(NAME_KINDS.indexOf(kind));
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

export function decodeCity(bytes: Uint8Array): City {
  const from = new ByteReader(bytes);
  for (const letter of MAGIC) {
    if (from.byte() !== letter.charCodeAt(0)) throw new Error('This is not a map file');
  }
  const city: City = {
    center: { lng: from.signed() / DEGREE_UNITS, lat: from.signed() / DEGREE_UNITS },
    halfSizeM: from.unsigned(),
    heights: null,
    cover: null,
    lines: [],
    buildings: [],
    names: [],
  };
  while (!from.isAtEnd) {
    const id = from.byte();
    const section = new ByteReader(from.bytes());
    const points = new PointReader(section);
    const many = <T>(count: number, read: () => T): T[] => Array.from({ length: count }, read);
    if (id === SECTIONS.heights) {
      const size = section.unsigned();
      const units = new Int32Array(size * size);
      for (let at = 0; at < units.length; at++) {
        units[at] = guessHeight(units, size, at) + section.signed();
      }
      city.heights = {
        size,
        metres: Float32Array.from(units, (unit) => unit / HEIGHT_UNITS_PER_M),
      };
    } else if (id === SECTIONS.cover) {
      city.cover = { size: section.unsigned(), pixels: section.bytes() };
    } else if (id === SECTIONS.lines) {
      city.lines = many(section.unsigned(), () => ({
        kind: kindAt(LINE_KINDS, section.byte()),
        points: many(section.unsigned(), () => points.read()),
      }));
    } else if (id === SECTIONS.buildings) {
      city.buildings = many(section.unsigned(), () => ({
        heightM: section.unsigned(),
        ring: many(section.unsigned(), () => points.read()),
      }));
    } else if (id === SECTIONS.names) {
      city.names = many(section.unsigned(), () => ({
        kind: kindAt(NAME_KINDS, section.byte()),
        at: points.read(),
        angleDeg: section.signed(),
        name: section.text(),
        nameHi: section.text(),
      }));
    }
  }
  return city;
}
