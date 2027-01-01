import type { Box } from './format.ts';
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
    const count = left.length;
    if (ear < 0) {
      // A corner on a straight line adds nothing, but can stand in the way of all others.
      const straight = left.findIndex((index, at) => {
        const corners = [left[(at + count - 1) % count], index, left[(at + 1) % count]];
        const [a, b, c] = corners.map((corner) => ring[corner ?? -1]);
        return a && b && c && cross(a, b, c) === 0;
      });
      if (straight >= 0) {
        left.splice(straight, 1);
        continue;
      }
    }
    // A shape that crosses itself can run out of ears. Then a small fault beats an endless loop.
    const at = Math.max(ear, 0);
    triangles.push(left[(at + count - 1) % count] ?? 0, left[at] ?? 0, left[(at + 1) % count] ?? 0);
    left.splice(at, 1);
  }
  return left.length === 3 ? [...triangles, ...left] : triangles;
}

/** Cuts a thin slit from each hole to the outline around it, so that one line goes around both. */
export function joinHoles([outline = [], ...holes]: readonly (readonly Point[])[]): Point[] {
  let ring = signedArea(outline) < 0 ? outline.toReversed() : [...outline];
  const left = holes.map((hole) => (signedArea(hole) > 0 ? hole.toReversed() : [...hole]));
  while (left.length > 0) {
    // The closest hole first. Otherwise a slit could run through a hole that lies on its way.
    let best = { awayM: Infinity, at: 0, from: 0, which: 0 };
    for (const [which, hole] of left.entries()) {
      for (const [at, [x, y]] of ring.entries()) {
        for (const [from, [hx, hy]] of hole.entries()) {
          const awayM = Math.hypot(hx - x, hy - y);
          if (awayM < best.awayM) best = { awayM, at, from, which };
        }
      }
    }
    const [hole = []] = left.splice(best.which, 1);
    const around = [...hole.slice(best.from), ...hole.slice(0, best.from + 1)];
    ring = [...ring.slice(0, best.at + 1), ...around, ...ring.slice(best.at)];
  }
  return ring;
}

function isEar(ring: readonly Point[], left: readonly number[], at: number): boolean {
  const count = left.length;
  const indexes = [left[(at + count - 1) % count], left[at], left[(at + 1) % count]];
  const [a, b, c] = indexes.map((index) => ring[index ?? -1]);
  if (!a || !b || !c || cross(a, b, c) <= 0) return false;
  return left.every((index, place) => {
    const point = ring[index];
    if (!point || indexes.includes(index) || !isInside(point, a, b, c)) return true;
    // The two ends of a slit lie on top of each other. They only block the cut if the outline
    // turns inwards there.
    if (a[0] === point[0] && a[1] === point[1]) return true;
    const before = ring[left[(place + count - 1) % count] ?? -1];
    const after = ring[left[(place + 1) % count] ?? -1];
    return !before || !after || cross(before, point, after) > 0;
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

/**
 * The smallest turned rectangle around an outline. One of its sides always lies along a side of the
 * outline, so it is enough to try each of them. Most houses here are rectangles anyway.
 */
export function boxAround(ring: readonly Point[]): Omit<Box, 'heightM'> {
  let best = { area: Infinity, at: [0, 0] as Point, lengthM: 0, widthM: 0, angleDeg: 0 };
  for (const [index, [x, y]] of ring.entries()) {
    const [toX, toY] = ring[(index + 1) % ring.length] ?? [x, y];
    const angle = Math.atan2(toY - y, toX - x);
    const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [px, py] of ring) {
      const along = px * cos + py * sin;
      const across = py * cos - px * sin;
      [left, right] = [Math.min(left, along), Math.max(right, along)];
      [low, high] = [Math.min(low, across), Math.max(high, across)];
    }
    const [lengthM, widthM] = [right - left, high - low];
    if (lengthM * widthM >= best.area) continue;
    const [a, b] = [(left + right) / 2, (low + high) / 2];
    best = {
      area: lengthM * widthM,
      at: [a * cos - b * sin, a * sin + b * cos],
      lengthM,
      widthM,
      angleDeg: (angle * 180) / Math.PI,
    };
  }
  const isTurned = best.widthM > best.lengthM;
  return {
    at: best.at,
    lengthM: Math.max(best.lengthM, best.widthM),
    widthM: Math.min(best.lengthM, best.widthM),
    angleDeg: (best.angleDeg + (isTurned ? 90 : 0) + 360) % 180,
  };
}
