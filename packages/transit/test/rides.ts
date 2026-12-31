import type { Point } from '@kitnidoor/map';
import type { Matched, Placed } from '@kitnidoor/routing';
import { networkOf, roadBetween } from '../../routing/test/helpers.ts';
import type { Ride } from '../src/index.ts';

/** A main road of twelve pieces of 500 m to the east, and a side street at each junction. */
export const PIECES = 12;
const junctions: Point[] = [
  ...Array.from({ length: PIECES + 1 }, (_, at): Point => [at * 500, 0]),
  ...Array.from({ length: PIECES + 1 }, (_, at): Point => [at * 500, 700]),
];
export const side = (at: number) => PIECES * 2 + at;
export const net = networkOf({
  junctions,
  roads: [
    ...Array.from({ length: PIECES }, (_, at) => roadBetween(junctions, at, at + 1)),
    // A parallel road, for detours.
    ...Array.from({ length: PIECES }, (_, at) =>
      roadBetween(junctions, PIECES + 1 + at, PIECES + 2 + at),
    ),
    ...Array.from({ length: PIECES + 1 }, (_, at) => roadBetween(junctions, at, PIECES + 1 + at)),
  ],
});
export const forward = (road: number) => road * 2;
export const main = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, at) => forward(from + at));

let count = 0;
/** A ride over whole roads, 100 m every 15 s, standing for 30 s at some metres from its start. */
export function rideOver(
  ways: number[],
  more: Partial<Ride> = {},
  halts: number[] = [],
  slower = 1,
): Ride {
  const wholeM = ways.reduce((sum, way) => sum + net.lengthM[way >> 1]!, 0);
  const placed: Placed[] = [];
  let timeS = 0;
  const add = (drivenM: number) => {
    let left = drivenM;
    const way = ways.find((each) => (left -= net.lengthM[each >> 1]!) <= 0) ?? ways.at(-1)!;
    placed.push({ road: way >> 1, way, at: [0, 0], alongM: 0, awayM: 0, drivenM, timeS });
  };
  for (let drivenM = 0; drivenM <= wholeM; drivenM += 100) {
    add(drivenM);
    if (halts.includes(drivenM)) {
      timeS += 30;
      add(drivenM);
    }
    timeS += 15 * slower;
  }
  const [from, to] = [placed[0]!, placed.at(-1)!];
  const pieces: Matched[] = [{ path: { ways, seconds: timeS, from, to }, placed }];
  return {
    id: `ride ${++count}`,
    kind: 'bus',
    line: '',
    startS: 36_000,
    waitS: null,
    pieces,
    ...more,
  };
}
