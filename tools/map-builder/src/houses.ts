import type { Box, Point } from '@kitnidoor/map';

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
