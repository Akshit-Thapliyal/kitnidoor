import type { Point } from '@kitnidoor/map';

/** Finds places on a line by their metres from its start. */
export function positionAt(line: readonly Point[]) {
  const lengths = [0];
  for (const [index, to] of line.entries()) {
    const from = line[index - 1];
    if (from) lengths.push(lengths.at(-1)! + Math.hypot(to[0] - from[0], to[1] - from[1]));
  }
  const at = (metres: number): Point => {
    const next = Math.max(
      1,
      lengths.findIndex((lengthM) => lengthM >= metres),
    );
    if (metres >= lengths.at(-1)!) return line.at(-1)!;
    const [from, to] = [line[next - 1]!, line[next] ?? line[next - 1]!];
    const partM = Math.max(0.001, lengths[next]! - lengths[next - 1]!);
    const share = Math.min(1, Math.max(0, (metres - lengths[next - 1]!) / partM));
    return [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share];
  };
  const between = (fromM: number, toM: number): Point[] => [
    at(fromM),
    ...line.filter((_, index) => lengths[index]! > fromM && lengths[index]! < toM),
    at(toM),
  ];
  return { lengthM: lengths.at(-1)!, at, between };
}
