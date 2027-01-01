/** Turns map objects into the plain lists of numbers that a graphics card reads. */
import {
  AREA_KINDS,
  bitAt,
  LINE_KINDS,
  type Area,
  type AreaKind,
  type Bits,
  type Box,
  type Building,
  type Heights,
  type LineKind,
  type MapLine,
} from './format.ts';
import { joinHoles, signedArea, simplify, triangulate } from './polygon.ts';
import type { Point } from './projection.ts';
import { WORLD_M } from './tiles.ts';

/** A square of the map. Only the squares in view are drawn. */
export interface Chunk {
  x: number;
  y: number;
  first: number;
  count: number;
}
/** Highways go on to the edge of the world, so the squares do too. */
const CHUNKS_ACROSS = 64;
export const CHUNK_M = WORLD_M / CHUNKS_ACROSS;
function chunkOf(x: number, y: number): number {
  const cell = (value: number) =>
    Math.min(CHUNKS_ACROSS - 1, Math.max(0, Math.floor((value + WORLD_M / 2) / CHUNK_M)));
  return cell(y) * CHUNKS_ACROSS + cell(x);
}
const middleOf = (chunk: number) => ({
  x: ((chunk % CHUNKS_ACROSS) + 0.5) * CHUNK_M - WORLD_M / 2,
  y: (Math.floor(chunk / CHUNKS_ACROSS) + 0.5) * CHUNK_M - WORLD_M / 2,
});

/** One list for the graphics card, square after square. */
function joined(groups: ReadonlyMap<number, readonly number[]>, numbersEach: number) {
  const length = [...groups.values()].reduce((sum, members) => sum + members.length, 0);
  const numbers = new Float32Array(length);
  const chunks: Chunk[] = [];
  let at = 0;
  for (const [chunk, members] of groups) {
    numbers.set(members, at);
    const [first, count] = [at / numbersEach, members.length / numbersEach];
    chunks.push({ ...middleOf(chunk), first, count });
    at += members.length;
  }
  return { numbers, chunks };
}

/** Two ends in metres, the kind (+16 for one way, +32 for a bridge), and how far along the road the piece starts. */
export const NUMBERS_PER_SEGMENT = 6;
/** How exactly roads and land follow the ground. */
export interface Exactness {
  /** Longer pieces of a road are cut, so that they follow the ground. */
  pieceM: number;
  /** The same for the sides of triangles. */
  sideM: number;
  toleranceM: number;
  /** Draws only these kinds of lines. */
  kinds: readonly LineKind[];
}
export const EXACT: Exactness = { pieceM: 45, sideM: 100, toleranceM: 0, kinds: LINE_KINDS };
/** Where a pixel is this large or larger, nobody can tell the rough version from the exact one. */
export const ROUGH_PIXEL_M = 22;
export const ROUGH: Exactness = {
  pieceM: 250,
  sideM: 500,
  toleranceM: 6,
  kinds: ['trunk', 'primary', 'secondary', 'river', 'rail'],
};

export interface LineMesh {
  segments: Float32Array;
  chunks: Chunk[];
}

export function lineMesh(all: readonly MapLine[], exactness = EXACT): LineMesh {
  const { pieceM, toleranceM, kinds } = exactness;
  const groups = new Map<number, number[]>();
  // Wide roads come last, so that they lie on top of the streets that join them.
  const lines = all
    .filter(({ kind }) => kinds.includes(kind))
    .sort((a, b) => LINE_KINDS.indexOf(b.kind) - LINE_KINDS.indexOf(a.kind));
  for (const { kind, points: drawn, isOneWay, isBridge } of lines) {
    const points = toleranceM > 0 ? simplify(drawn, toleranceM) : drawn;
    const info = LINE_KINDS.indexOf(kind) + (isOneWay ? 16 : 0) + (isBridge ? 32 : 0);
    let passedM = 0;
    for (const [index, to] of points.slice(1).entries()) {
      const from = points[index] ?? to;
      const lengthM = Math.hypot(to[0] - from[0], to[1] - from[1]);
      const pieces = Math.ceil(lengthM / pieceM) || 1;
      for (let piece = 0; piece < pieces; piece++) {
        const at = (share: number): Point => [
          from[0] + (to[0] - from[0]) * share,
          from[1] + (to[1] - from[1]) * share,
        ];
        const start = at(piece / pieces);
        // By piece, not by line: a river may end far from the square where it starts.
        const chunk = chunkOf(...start);
        const numbers = groups.get(chunk) ?? [];
        groups.set(chunk, numbers);
        numbers.push(
          ...start,
          ...at((piece + 1) / pieces),
          info,
          passedM + (lengthM * piece) / pieces,
        );
      }
      passedM += lengthM;
    }
  }
  const { numbers: segments, chunks } = joined(groups, NUMBERS_PER_SEGMENT);
  return { segments, chunks };
}

/** Place, and the kind of land. */
export const NUMBERS_PER_AREA_CORNER = 3;

export interface AreaMesh {
  corners: Float32Array;
  chunks: Chunk[];
}

type Triangle = [Point, Point, Point];
type Land = { kind: AreaKind; triangles: Triangle[] }[];

/** The slow half of the work. Both versions of the land start from it. */
export function trianglesOf(areas: readonly Area[]): Land {
  return areas.map(({ kind, rings }) => {
    const ring = joinHoles(rings);
    const corners = triangulate(ring).map((at): Point => ring[at] ?? [0, 0]);
    const triangles: Triangle[] = [];
    for (let at = 0; at < corners.length; at += 3) {
      triangles.push([corners[at]!, corners[at + 1]!, corners[at + 2]!]);
    }
    return { kind, triangles };
  });
}

/** Parks, campuses and lakes as triangles, three corners for each, sorted into squares. */
export function areaMesh(land: Land, { sideM } = EXACT): AreaMesh {
  const groups = new Map<number, number[]>();
  for (const { kind, triangles } of land) {
    const waiting = [...triangles];
    for (let next = waiting.pop(); next; next = waiting.pop()) {
      const [a, b, c] = next;
      const sides = [
        Math.hypot(b[0] - a[0], b[1] - a[1]),
        Math.hypot(c[0] - b[0], c[1] - b[1]),
        Math.hypot(a[0] - c[0], a[1] - c[1]),
      ];
      const longest = Math.max(...sides);
      if (longest <= sideM) {
        const chunk = chunkOf(a[0], a[1]);
        const numbers = groups.get(chunk) ?? [];
        groups.set(chunk, numbers);
        for (const [x, y] of next) numbers.push(x, y, AREA_KINDS.indexOf(kind));
        continue;
      }
      // Cut in the middle of the longest side. Two neighbours cut their common side alike.
      const first = sides.indexOf(longest);
      const [from, to, rest] = [next[first]!, next[(first + 1) % 3]!, next[(first + 2) % 3]!];
      const middle: Point = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2];
      waiting.push([from, middle, rest], [middle, to, rest]);
    }
  }
  const { numbers: corners, chunks } = joined(groups, NUMBERS_PER_AREA_CORNER);
  return { corners, chunks };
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

/** Place, height, middle of the house, random number, where the wall faces, and which sides show. */
export const NUMBERS_PER_CORNER = 9;
export interface BuildingMesh {
  /** Three corners for each triangle: first all roofs, then all walls. */
  corners: Float32Array;
  roofCorners: number;
}

/** Buildings with a drawn outline: flat roofs and walls. Places are measured from `origin`. */
export function buildingMesh(buildings: readonly Building[], origin: Point): BuildingMesh {
  const roofs: number[] = [];
  const walls: number[] = [];
  for (const { heightM, ring: drawn } of buildings) {
    const ring = signedArea(drawn) < 0 ? drawn.toReversed() : drawn;
    const count = ring.length;
    const middleX = ring.reduce((sum, [x]) => sum + x, 0) / count - origin[0];
    const middleY = ring.reduce((sum, [, y]) => sum + y, 0) / count - origin[1];
    const house = [middleX, middleY, chanceAt(middleX, middleY)];
    const at = (index: number): Point => {
      const [x, y] = ring[index % count] ?? [0, 0];
      return [x - origin[0], y - origin[1]];
    };
    const triangles = triangulate(ring);
    for (let first = 0; first < triangles.length; first += 3) {
      const corners = triangles.slice(first, first + 3);
      // A side of the triangle is a side of the house if its ends are neighbours in the outline.
      let mask = 0;
      for (const side of [0, 1, 2]) {
        const apart = Math.abs((corners[(side + 1) % 3] ?? 0) - (corners[(side + 2) % 3] ?? 0));
        if (apart === 1 || apart === count - 1) mask |= 1 << side;
      }
      for (const index of corners) roofs.push(...at(index), heightM, ...house, 0, 0, mask);
    }
    for (let side = 0; side < count; side++) {
      const [a, b] = [at(side), at(side + 1)];
      const lengthM = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      const facing = [(b[1] - a[1]) / lengthM, (a[0] - b[0]) / lengthM, 0];
      for (const [corner, upM] of [
        [a, 0],
        [b, 0],
        [b, heightM],
        [a, 0],
        [b, heightM],
        [a, heightM],
      ] as const) {
        walls.push(...corner, upM, ...house, ...facing);
      }
    }
  }
  const corners = new Float32Array(roofs.length + walls.length);
  corners.set(roofs);
  corners.set(walls, roofs.length);
  return { corners, roofCorners: roofs.length / NUMBERS_PER_CORNER };
}

export const BYTES_PER_TREE = 8;
/** More would cost time and look the same, as the ground below a wood is green too. */
const MOST_TREES = 9000;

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
  places.length = Math.min(places.length, MOST_TREES);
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
