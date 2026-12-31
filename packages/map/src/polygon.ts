import type { Point } from './projection.ts';

/** Positive if the corners run against the clock. */
export function signedArea(ring: readonly Point[]): number {
  let sum = 0;
  for (const [index, [x, y]] of ring.entries()) {
    const [nextX, nextY] = ring[(index + 1) % ring.length] ?? [x, y];
    sum += x * nextY - nextX * y;
  }
  return sum / 2;
}

const cross = (a: Point, b: Point, c: Point) =>
  (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

const isInside = (p: Point, a: Point, b: Point, c: Point) =>
  cross(a, b, p) >= 0 && cross(b, c, p) >= 0 && cross(c, a, p) >= 0;

/**
 * Cuts a shape without holes into triangles, because a graphics card draws nothing else. It cuts
 * off one corner after another ("ear clipping"). Slow for thousands of corners, but a building has
 * about six. Returns three positions in `ring` for each triangle.
 */
export function triangulate(ring: readonly Point[]): number[] {
  const triangles: number[] = [];
  const left = ring.map((_, index) => index);
  if (signedArea(ring) < 0) left.reverse();
  while (left.length > 3) {
    const ear = left.findIndex((_, at) => isEar(ring, left, at));
    // A shape that crosses itself can run out of ears. Then a small fault beats an endless loop.
    const at = Math.max(ear, 0);
    const count = left.length;
    triangles.push(left[(at + count - 1) % count] ?? 0, left[at] ?? 0, left[(at + 1) % count] ?? 0);
    left.splice(at, 1);
  }
  return left.length === 3 ? [...triangles, ...left] : triangles;
}

function isEar(ring: readonly Point[], left: readonly number[], at: number): boolean {
  const count = left.length;
  const indexes = [left[(at + count - 1) % count], left[at], left[(at + 1) % count]];
  const [a, b, c] = indexes.map((index) => ring[index ?? -1]);
  if (!a || !b || !c || cross(a, b, c) <= 0) return false;
  return left.every((index) => {
    const point = ring[index];
    if (!point || indexes.includes(index)) return true;
    return !isInside(point, a, b, c);
  });
}

/** Leaves out points that move the line by less than `toleranceM` (Douglas and Peucker, 1973). */
export function simplify(line: readonly Point[], toleranceM: number): Point[] {
  const keep = new Set([0, line.length - 1]);
  const parts: [number, number][] = [[0, line.length - 1]];
  for (let part = parts.pop(); part; part = parts.pop()) {
    const [from, to] = part;
    const [start, end] = [line[from], line[to]];
    if (!start || !end) continue;
    let furthest = 0;
    let furthestM = toleranceM;
    for (let index = from + 1; index < to; index++) {
      const point = line[index];
      const awayM = point ? distanceToSegment(point, start, end) : 0;
      if (awayM > furthestM) [furthest, furthestM] = [index, awayM];
    }
    if (furthest === 0) continue;
    keep.add(furthest);
    parts.push([from, furthest], [furthest, to]);
  }
  return line.filter((_, index) => keep.has(index));
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const lengthSquared = dx * dx + dy * dy;
  const along = lengthSquared === 0 ? 0 : ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / lengthSquared;
  const share = Math.min(1, Math.max(0, along));
  return Math.hypot(p[0] - a[0] - share * dx, p[1] - a[1] - share * dy);
}
