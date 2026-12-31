/** Turns map objects into the plain lists of numbers that a graphics card reads. */
import { LINE_KINDS, type Building, type Heights, type MapLine } from './city.ts';
import type { Ground } from './ground.ts';
import { signedArea, triangulate } from './polygon.ts';

/** A square of the map. Only the squares in view are drawn. */
export interface Chunk {
  x: number;
  y: number;
  first: number;
  count: number;
}
export const CHUNKS_ACROSS = 10;

function chunkOf(x: number, y: number, halfSizeM: number): number {
  const cell = (value: number) =>
    Math.min(
      CHUNKS_ACROSS - 1,
      Math.max(0, Math.floor(((value + halfSizeM) / (2 * halfSizeM)) * CHUNKS_ACROSS)),
    );
  return cell(y) * CHUNKS_ACROSS + cell(x);
}
/** Sorts things into squares. */
function inChunks<T>(
  things: readonly T[],
  placeOf: (thing: T) => readonly [number, number],
  ground: Ground,
) {
  const groups = new Map<number, T[]>();
  for (const thing of things) {
    const chunk = chunkOf(...placeOf(thing), ground.halfSizeM);
    const group = groups.get(chunk);
    if (group) group.push(thing);
    else groups.set(chunk, [thing]);
  }
  const sizeM = (2 * ground.halfSizeM) / CHUNKS_ACROSS;
  return [...groups].map(([chunk, members]) => ({
    x: ((chunk % CHUNKS_ACROSS) + 0.5) * sizeM - ground.halfSizeM,
    y: (Math.floor(chunk / CHUNKS_ACROSS) + 0.5) * sizeM - ground.halfSizeM,
    members,
  }));
}

/** Two ends in metres and the kind. */
export const NUMBERS_PER_SEGMENT = 7;

export interface LineMesh {
  segments: Float32Array;
  chunks: Chunk[];
}

/** Cuts lines into pieces short enough to follow the ground. */
export function lineMesh(lines: readonly MapLine[], ground: Ground): LineMesh {
  const numbers: number[] = [];
  const chunks: Chunk[] = [];
  for (const { x, y, members } of inChunks(lines, ({ points }) => points[0] ?? [0, 0], ground)) {
    const first = numbers.length / NUMBERS_PER_SEGMENT;
    // Wide roads come last, so that they lie on top of the streets that join them.
    members.sort((a, b) => LINE_KINDS.indexOf(b.kind) - LINE_KINDS.indexOf(a.kind));
    for (const { kind, points } of members) {
      for (const [index, to] of points.slice(1).entries()) {
        const from = points[index] ?? to;
        const pieces = Math.ceil(Math.hypot(to[0] - from[0], to[1] - from[1]) / ground.stepM) || 1;
        const place = (share: number) => {
          const px = from[0] + (to[0] - from[0]) * share;
          const py = from[1] + (to[1] - from[1]) * share;
          return [px, py, ground.heightAt(px, py)] as const;
        };
        for (let piece = 0; piece < pieces; piece++) {
          const [a, b] = [place(piece / pieces), place((piece + 1) / pieces)];
          numbers.push(...a, ...b, LINE_KINDS.indexOf(kind));
        }
      }
    }
    chunks.push({ x, y, first, count: numbers.length / NUMBERS_PER_SEGMENT - first });
  }
  return { segments: new Float32Array(numbers), chunks };
}

export const BYTES_PER_CORNER = 24;

export interface BuildingMesh {
  corners: ArrayBuffer;
  triangles: Uint32Array;
  chunks: Chunk[];
}

/**
 * Walls and flat roofs. Each corner holds its place, the height of the ground below it, its
 * direction (x, y, is it a roof, a random number), and metres along and up the wall for windows.
 */
export function buildingMesh(buildings: readonly Building[], ground: Ground): BuildingMesh {
  const cornerCount = buildings.reduce((sum, { ring }) => sum + ring.length * 5, 0);
  const corners = new DataView(new ArrayBuffer(cornerCount * BYTES_PER_CORNER));
  const triangles: number[] = [];
  const chunks: Chunk[] = [];
  let written = 0;
  const corner = (
    [x, y]: readonly [number, number],
    [z, floorM]: readonly [number, number],
    [nx, ny, roof, seed]: readonly [number, number, number, number],
    [alongM, upM]: readonly [number, number],
  ) => {
    const at = written * BYTES_PER_CORNER;
    for (const [index, value] of [x, y, z, floorM].entries()) {
      corners.setFloat32(at + index * 4, value, true);
    }
    for (const [index, value] of [nx, ny, roof, seed].entries()) {
      corners.setInt8(at + 16 + index, Math.round(value * 127));
    }
    corners.setUint16(at + 20, Math.round(alongM * 10), true);
    corners.setUint16(at + 22, Math.round(upM * 10), true);
    return written++;
  };
  const placeOf = ({ ring }: Building) => ring[0] ?? ([0, 0] as const);
  for (const { x, y, members } of inChunks(buildings, placeOf, ground)) {
    const first = triangles.length;
    for (const [index, building] of members.entries()) {
      const ring = signedArea(building.ring) < 0 ? building.ring.toReversed() : building.ring;
      // On a slope the walls start at the lowest corner and the roof stays level.
      const floorM = Math.min(...ring.map(([px, py]) => ground.heightAt(px, py)));
      const topM = floorM + building.heightM;
      const seed = (index * 0.618_034) % 1;
      for (const [side, from] of ring.entries()) {
        const to = ring[(side + 1) % ring.length] ?? from;
        const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
        const lengthM = Math.hypot(dx, dy) || 1;
        const facing = [dy / lengthM, -dx / lengthM, 0, seed] as const;
        const a = corner(from, [floorM, floorM], facing, [0, 0]);
        const b = corner(to, [floorM, floorM], facing, [lengthM, 0]);
        const c = corner(to, [topM, floorM], facing, [lengthM, building.heightM]);
        const d = corner(from, [topM, floorM], facing, [0, building.heightM]);
        triangles.push(a, b, c, a, c, d);
      }
      const roof = written;
      for (const point of ring) corner(point, [topM, floorM], [0, 0, 1, seed], [0, 0]);
      for (const at of triangulate(ring)) triangles.push(roof + at);
    }
    chunks.push({ x, y, first, count: triangles.length - first });
  }
  return { corners: corners.buffer, triangles: new Uint32Array(triangles), chunks };
}

/** Two flat triangles for each square of the ground, cut as `Ground.heightAt` cuts them. */
export function groundTriangles(size: number): Uint32Array {
  const triangles = new Uint32Array((size - 1) ** 2 * 6);
  let at = 0;
  for (let row = 0; row < size - 1; row++) {
    for (let column = 0; column < size - 1; column++) {
      const south = row * size + column;
      const north = south + size;
      triangles.set([south, south + 1, north, south + 1, north + 1, north], at);
      at += 6;
    }
  }
  return triangles;
}

/**
 * How the ground is tilted, as a picture: x and y of its direction, and how deep it lies between
 * its surroundings. The picture is finer than the triangles, so hills keep their detail.
 */
export function reliefPicture(heights: Heights, halfSizeM: number, steepness: number): Uint8Array {
  const { size, metres } = heights;
  const spanM = (4 * halfSizeM) / (size - 1);
  const pixels = new Uint8Array(size * size * 4);
  const limit = (value: number) => Math.min(size - 1, Math.max(0, value));
  const byte = (value: number) => Math.min(255, Math.max(0, Math.round(127.5 + value * 127.5)));
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      const at = (dx: number, dy: number) =>
        metres[limit(row + dy) * size + limit(column + dx)] ?? 0;
      const eastwards = ((at(1, 0) - at(-1, 0)) * steepness) / spanM;
      const northwards = ((at(0, 1) - at(0, -1)) * steepness) / spanM;
      const length = Math.hypot(eastwards, northwards, 1);
      const around = (at(9, 0) + at(-9, 0) + at(0, 9) + at(0, -9)) / 4;
      const pixel = (row * size + column) * 4;
      pixels[pixel] = byte(-eastwards / length);
      pixels[pixel + 1] = byte(-northwards / length);
      pixels[pixel + 2] = byte((at(0, 0) - around) / 120);
      pixels[pixel + 3] = 255;
    }
  }
  return pixels;
}
