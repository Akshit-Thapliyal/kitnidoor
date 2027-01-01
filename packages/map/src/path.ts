import { Lens, LIMITS, type CameraState } from './camera.ts';
import type { Point } from './projection.ts';

/** A way that is drawn over the map, such as a route or a walk. */
export interface MapPath {
  id: string;
  line: readonly Point[];
  /** As `#rrggbb`. */
  colour: string;
  style: 'solid' | 'dots';
  /** The other choices: thinner, below the chosen one. */
  isQuiet: boolean;
  /** Grows while the reader watches, so it is not drawn from its start each time. */
  isLive?: boolean;
  /** Written on the path, such as "18 min", and where. */
  note?: { text: string; at: Point };
}
/** Many short lines of one colour, such as all slow roads. Drawn over the paths. */
export interface MapFlow {
  colour: string;
  lines: readonly (readonly Point[])[];
  widthPx: number;
}
export interface MapMark {
  at: Point;
  kind: 'start' | 'end' | 'stop';
  colour: string;
  /** Written beside it. Empty for none. */
  label: string;
}

/** How far a place is from a line, in metres. */
export function awayFromLine(line: readonly Point[], [px, py]: Point): number {
  let best = Infinity;
  for (const [index, to] of line.entries()) {
    const from = line[index - 1] ?? to;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const square = dx * dx + dy * dy;
    const share =
      square > 0
        ? Math.min(1, Math.max(0, ((px - from[0]) * dx + (py - from[1]) * dy) / square))
        : 0;
    best = Math.min(best, Math.hypot(px - from[0] - dx * share, py - from[1] - dy * share));
  }
  return best;
}

/** A place on a line for its note: far from the other lines, and not close to its ends. */
export function noteSpot(line: readonly Point[], others: readonly (readonly Point[])[]): Point {
  const lengths = [0];
  for (const [index, to] of line.entries()) {
    const from = line[index - 1];
    if (from) lengths.push((lengths.at(-1) ?? 0) + Math.hypot(to[0] - from[0], to[1] - from[1]));
  }
  const wholeM = lengths.at(-1) ?? 0;
  let best: { at: Point; score: number } = { at: line[0] ?? [0, 0], score: -1 };
  for (let step = 4; step <= 16; step++) {
    const wantedM = (wholeM * step) / 20;
    const index = Math.max(
      1,
      lengths.findIndex((lengthM) => lengthM >= wantedM),
    );
    const [from, to] = [line[index - 1], line[index]];
    if (!from || !to) continue;
    const share =
      (wantedM - (lengths[index - 1] ?? 0)) /
      Math.max(0.01, (lengths[index] ?? 0) - (lengths[index - 1] ?? 0));
    const at: Point = [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
    const awayM = Math.min(wholeM / 4, ...others.map((other) => awayFromLine(other, at)));
    // Between equal places, the middle wins.
    const score = awayM - Math.abs(step - 10) * wholeM * 0.002;
    if (score > best.score) best = { at, score };
  }
  return best.at;
}

export interface Padding {
  left: number;
  top: number;
  right: number;
  bottom: number;
}
const LEAST_DISTANCE_M = 700;

const FIT_ROUNDS = 12;

/** The camera that shows all places in the part of the picture that no panel covers. */
export function fitCamera(
  places: readonly Point[],
  { width, height, focalPx }: { width: number; height: number; focalPx: number },
  padding: Padding,
  pitchDeg: number,
): CameraState {
  const xs = places.map(([x]) => x);
  const ys = places.map(([, y]) => y);
  const [west, east] = [Math.min(...xs), Math.max(...xs)];
  const [south, north] = [Math.min(...ys), Math.max(...ys)];
  const freeX = Math.max(60, width - padding.left - padding.right);
  const freeY = Math.max(60, height - padding.top - padding.bottom);
  const flat = Math.cos((pitchDeg * Math.PI) / 180);
  // A tilted view shows less of what is near, so it needs some more room.
  const spare = 1.12 + (1 - flat) * 0.5;
  const wanted =
    Math.max((east - west) / freeX, ((north - south) * flat) / freeY, LEAST_DISTANCE_M / focalPx) *
    spare;
  // The camera cannot go further away than this, and the shift below must know.
  const metresPerPx = Math.min(wanted, LIMITS.furthestM / focalPx);
  const camera: CameraState = {
    x: (west + east) / 2 - ((padding.left - padding.right) / 2) * metresPerPx,
    y:
      (south + north) / 2 +
      (((padding.top - padding.bottom) / 2) * metresPerPx) / Math.max(0.35, flat),
    distanceM: metresPerPx * focalPx,
    bearingDeg: 0,
    pitchDeg,
  };
  // From above, every pixel is worth the same, and the sum above is exact.
  if (pitchDeg === 0) return camera;
  // Tilted, what is near is larger. So look where the places really land, and correct that.
  for (let round = 0; round < FIT_ROUNDS; round++) {
    const lens = new Lens(camera, 0, width, height);
    const seen = places.flatMap(([x, y]) => lens.project([x, y, 0]) ?? []);
    if (seen.length === 0) break;
    const acrossPx = seen.map(({ x }) => x);
    const downPx = seen.map(({ y }) => y);
    const [left, right] = [Math.min(...acrossPx), Math.max(...acrossPx)];
    const [top, bottom] = [Math.min(...downPx), Math.max(...downPx)];
    const perPx = camera.distanceM / focalPx;
    camera.x += ((left + right) / 2 - padding.left - freeX / 2) * perPx;
    camera.y -= (((top + bottom) / 2 - padding.top - freeY / 2) * perPx) / Math.max(0.35, flat);
    const tooLarge = Math.max((right - left) / freeX, (bottom - top) / freeY);
    if (tooLarge > 1) {
      camera.distanceM = Math.min(LIMITS.furthestM, camera.distanceM * tooLarge * 1.02);
    }
  }
  return camera;
}
