import type { Point } from '@kitnidoor/map';

/** The line from its start up to this share of its length. */
export function firstPart(line: readonly Point[], share: number): Point[] {
  const lengths = line.slice(1).map(([x, y], at) => {
    const [fromX, fromY] = line[at] ?? [x, y];
    return Math.hypot(x - fromX, y - fromY);
  });
  let left = lengths.reduce((sum, length) => sum + length, 0) * share;
  const part = line.slice(0, 1);
  for (const [at, length] of lengths.entries()) {
    const [from, to] = [line[at], line[at + 1]];
    if (!from || !to || left <= 0) break;
    const reach = length === 0 ? 1 : Math.min(1, left / length);
    part.push([from[0] + (to[0] - from[0]) * reach, from[1] + (to[1] - from[1]) * reach]);
    left -= length;
  }
  return part;
}
