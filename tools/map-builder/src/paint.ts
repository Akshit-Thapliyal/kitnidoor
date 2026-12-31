import type { Point } from '@kitnidoor/map';

/** Lines through each pixel. More give softer edges. */
const LINES_PER_PIXEL = 4;

/**
 * Paints shapes into one colour of a picture. A place is inside if a line from the left crosses the
 * outline an odd number of times, so holes and shapes in several pieces need no special care.
 */
export function paintArea(
  picture: { size: number; pixels: Uint8Array },
  channel: number,
  rings: readonly (readonly Point[])[],
): void {
  const { size, pixels } = picture;
  const edges = rings.flatMap((ring) =>
    ring.slice(1).flatMap((to, index) => {
      const from = ring[index];
      return from && from[1] !== to[1] ? [{ from, to }] : [];
    }),
  );
  if (edges.length === 0) return;
  let bottom = Infinity;
  let top = -Infinity;
  for (const { from, to } of edges) {
    bottom = Math.min(bottom, from[1], to[1]);
    top = Math.max(top, from[1], to[1]);
  }
  const covered = new Float32Array(size);
  for (let row = Math.max(0, Math.floor(bottom)); row <= Math.min(size - 1, top); row++) {
    covered.fill(0);
    for (let line = 0; line < LINES_PER_PIXEL; line++) {
      const y = row + (line + 0.5) / LINES_PER_PIXEL;
      const crossings = edges
        .filter(({ from, to }) => from[1] <= y !== to[1] <= y)
        .map(({ from, to }) => from[0] + ((y - from[1]) / (to[1] - from[1])) * (to[0] - from[0]))
        .sort((a, b) => a - b);
      for (let pair = 0; pair + 1 < crossings.length; pair += 2) {
        const start = Math.max(0, crossings[pair] ?? 0);
        const end = Math.min(size, crossings[pair + 1] ?? 0);
        for (let column = Math.floor(start); column < end; column++) {
          const share = Math.min(end, column + 1) - Math.max(start, column);
          covered[column] = (covered[column] ?? 0) + share / LINES_PER_PIXEL;
        }
      }
    }
    for (const [column, share] of covered.entries()) {
      const at = (row * size + column) * 4 + channel;
      if (share > 0) pixels[at] = Math.max(pixels[at] ?? 0, Math.round(Math.min(1, share) * 255));
    }
  }
}

/** Spreads values over their surroundings, so that single points become a smooth density. */
export function blur(values: Float32Array, size: number, radius: number): Float32Array {
  let from = values;
  // Three plain averages in a row come close to a bell curve.
  for (let pass = 0; pass < 3; pass++) {
    for (const [step, line] of [
      [1, size],
      [size, 1],
    ] as const) {
      const to = new Float32Array(from.length);
      for (let index = 0; index < size; index++) {
        let sum = 0;
        const value = (at: number) =>
          at < 0 || at >= size ? 0 : (from[index * line + at * step] ?? 0);
        for (let at = -radius; at < radius; at++) sum += value(at);
        for (let at = 0; at < size; at++) {
          sum += value(at + radius) - value(at - radius - 1);
          to[index * line + at * step] = sum / (2 * radius + 1);
        }
      }
      from = to;
    }
  }
  return from;
}
