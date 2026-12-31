/** Turns map objects into the plain lists of numbers that a graphics card reads. */
import { bitAt, LINE_KINDS, type Bits, type Box, type Building, type Heights } from './format.ts';
import type { MapLine } from './format.ts';
import { signedArea, triangulate } from './polygon.ts';
import type { Point } from './projection.ts';
import { DETAIL_M } from './tiles.ts';

/** A square of the map. Only the squares in view are drawn. */
export interface Chunk {
  x: number;
  y: number;
  first: number;
  count: number;
}
export const CHUNKS_ACROSS = 12;

/** Two ends in metres, the kind, and how far along the road the piece starts. */
export const NUMBERS_PER_SEGMENT = 6;
/** Longer pieces are cut, so that they follow the ground. */
const LONGEST_PIECE_M = 45;

export interface LineMesh {
  segments: Float32Array;
  chunks: Chunk[];
}

export function lineMesh(lines: readonly MapLine[]): LineMesh {
  const groups = new Map<number, MapLine[]>();
  const sizeM = DETAIL_M / CHUNKS_ACROSS;
  const cell = (value: number) =>
    Math.min(CHUNKS_ACROSS - 1, Math.max(0, Math.floor((value + DETAIL_M / 2) / sizeM)));
  for (const line of lines) {
    const [x, y] = line.points[0] ?? [0, 0];
    const chunk = cell(y) * CHUNKS_ACROSS + cell(x);
    const group = groups.get(chunk);
    if (group) group.push(line);
    else groups.set(chunk, [line]);
  }
  const numbers: number[] = [];
  const chunks: Chunk[] = [];
  for (const [chunk, members] of groups) {
    const first = numbers.length / NUMBERS_PER_SEGMENT;
    // Wide roads come last, so that they lie on top of the streets that join them.
    members.sort((a, b) => LINE_KINDS.indexOf(b.kind) - LINE_KINDS.indexOf(a.kind));
    for (const { kind, points } of members) {
      let passedM = 0;
      for (const [index, to] of points.slice(1).entries()) {
        const from = points[index] ?? to;
        const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const pieces = Math.ceil(lengthM / LONGEST_PIECE_M) || 1;
        for (let piece = 0; piece < pieces; piece++) {
          const at = (share: number): Point => [
            from[0] + (to[0] - from[0]) * share,
            from[1] + (to[1] - from[1]) * share,
          ];
          numbers.push(
            ...at(piece / pieces),
            ...at((piece + 1) / pieces),
            LINE_KINDS.indexOf(kind),
            passedM + (lengthM * piece) / pieces,
          );
        }
        passedM += lengthM;
      }
    }
    chunks.push({
      x: ((chunk % CHUNKS_ACROSS) + 0.5) * sizeM - DETAIL_M / 2,
      y: (Math.floor(chunk / CHUNKS_ACROSS) + 0.5) * sizeM - DETAIL_M / 2,
      first,
      count: numbers.length / NUMBERS_PER_SEGMENT - first,
    });
  }
  return { segments: new Float32Array(numbers), chunks };
}

export const BYTES_PER_BOX = 12;
/** Always the same for the same place, so that a house keeps its colour. */
export function chanceAt(x: number, y: number): number {
  const value = Math.sin(x * 12.9898 + y * 78.233) * 43_758.5453;
  return value - Math.floor(value);
}

/**
 * Twelve bytes for each house: place in its tile, length and width in decimetres, direction, height
 * and a random number for its colour. The card builds the walls from them.
 */
export function boxMesh(boxes: readonly Box[], origin: Point, tileM: number): Uint8Array {
  const view = new DataView(new ArrayBuffer(boxes.length * BYTES_PER_BOX));
  const share = (value: number) => Math.min(65_535, Math.max(0, Math.round(value * 65_535)));
  for (const [index, { at, lengthM, widthM, angleDeg, heightM }] of boxes.entries()) {
    const byte = index * BYTES_PER_BOX;
    view.setUint16(byte, share((at[0] - origin[0]) / tileM), true);
    view.setUint16(byte + 2, share((at[1] - origin[1]) / tileM), true);
    view.setUint16(byte + 4, Math.round(lengthM * 10), true);
    view.setUint16(byte + 6, Math.round(widthM * 10), true);
    view.setUint8(byte + 8, Math.round((angleDeg / 180) * 255));
    view.setUint8(byte + 9, Math.min(255, Math.round(heightM * 2)));
    view.setUint8(byte + 10, Math.floor(chanceAt(...at) * 256));
  }
  return new Uint8Array(view.buffer);
}

/** Place, height above the ground, middle of the house, and a random number. */
export const NUMBERS_PER_CORNER = 6;
export interface BuildingMesh {
  corners: Float32Array;
  triangles: Uint32Array;
}

/** Buildings with a drawn outline: walls and flat roofs. Places are measured from `origin`. */
export function buildingMesh(buildings: readonly Building[], origin: Point): BuildingMesh {
  const corners: number[] = [];
  const triangles: number[] = [];
  for (const { heightM, ring: drawn } of buildings) {
    const ring = signedArea(drawn) < 0 ? drawn.toReversed() : drawn;
    const count = ring.length;
    const first = corners.length / NUMBERS_PER_CORNER;
    const middleX = ring.reduce((sum, [x]) => sum + x, 0) / count - origin[0];
    const middleY = ring.reduce((sum, [, y]) => sum + y, 0) / count - origin[1];
    const chance = chanceAt(middleX, middleY);
    for (const upM of [0, heightM]) {
      for (const [x, y] of ring) {
        corners.push(x - origin[0], y - origin[1], upM, middleX, middleY, chance);
      }
    }
    for (let side = 0; side < count; side++) {
      const [a, b] = [first + side, first + ((side + 1) % count)];
      triangles.push(a, b, b + count, a, b + count, a + count);
    }
    for (const at of triangulate(ring)) triangles.push(first + count + at);
  }
  return { corners: new Float32Array(corners), triangles: new Uint32Array(triangles) };
}

export const BYTES_PER_TREE = 8;

/** One tree near the middle of each marked square, in random order: the first half is a thin wood. */
export function treeMesh(trees: Bits, tileM: number): Uint8Array {
  const places: number[] = [];
  for (let at = 0; at < trees.size ** 2; at++) {
    if (bitAt(trees, at % trees.size, Math.floor(at / trees.size))) places.push(at);
  }
  for (let last = places.length - 1; last > 0; last--) {
    const other = Math.floor(chanceAt(last, 7) * (last + 1));
    [places[last], places[other]] = [places[other] ?? 0, places[last] ?? 0];
  }
  const view = new DataView(new ArrayBuffer(places.length * BYTES_PER_TREE));
  const cellM = tileM / trees.size;
  for (const [index, at] of places.entries()) {
    const [column, row] = [at % trees.size, Math.floor(at / trees.size)];
    const x = (column + 0.1 + 0.8 * chanceAt(column, row)) * cellM;
    const y = (row + 0.1 + 0.8 * chanceAt(row, column + 0.5)) * cellM;
    const byte = index * BYTES_PER_TREE;
    view.setUint16(byte, Math.round((x / tileM) * 65_535), true);
    view.setUint16(byte + 2, Math.round((y / tileM) * 65_535), true);
    view.setUint8(byte + 4, Math.floor(chanceAt(at, 3) * 256));
    view.setUint8(byte + 5, Math.floor(chanceAt(at, 11) * 256));
  }
  return new Uint8Array(view.buffer);
}

/**
 * How the ground is tilted, as a picture: x and y of its direction, and how deep it lies between
 * its surroundings.
 */
export function reliefPicture({ size, metres, halfSizeM }: Heights, steepness: number): Uint8Array {
  const slope = steepness / ((4 * halfSizeM) / (size - 1));
  const pixels = new Uint8Array(size * size * 4);
  const reach = Math.max(2, Math.round(260 / ((2 * halfSizeM) / (size - 1))));
  for (let row = 0; row < size; row++) {
    const at = row * size;
    const south = Math.max(0, row - 1) * size;
    const north = Math.min(size - 1, row + 1) * size;
    const farSouth = Math.max(0, row - reach) * size;
    const farNorth = Math.min(size - 1, row + reach) * size;
    for (let column = 0; column < size; column++) {
      const left = Math.max(0, column - 1);
      const right = Math.min(size - 1, column + 1);
      const eastwards = ((metres[at + right] ?? 0) - (metres[at + left] ?? 0)) * slope;
      const northwards = ((metres[north + column] ?? 0) - (metres[south + column] ?? 0)) * slope;
      const shrink = 127.5 / Math.sqrt(eastwards * eastwards + northwards * northwards + 1);
      const around =
        ((metres[at + Math.max(0, column - reach)] ?? 0) +
          (metres[at + Math.min(size - 1, column + reach)] ?? 0) +
          (metres[farSouth + column] ?? 0) +
          (metres[farNorth + column] ?? 0)) /
        4;
      const pixel = (at + column) * 4;
      pixels[pixel] = 127.5 - eastwards * shrink;
      pixels[pixel + 1] = 127.5 - northwards * shrink;
      pixels[pixel + 2] = Math.min(
        255,
        Math.max(0, 127.5 + ((metres[at + column] ?? 0) - around) * 1.1),
      );
      pixels[pixel + 3] = 255;
    }
  }
  return pixels;
}
