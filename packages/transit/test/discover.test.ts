import type { Point } from '@kitnidoor/map';
import type { Matched, Placed } from '@kitnidoor/routing';
import { describe, expect, it } from 'vitest';
import { networkOf, roadBetween } from '../../routing/test/helpers.ts';
import { discover, publish, simplified, type Ride } from '../src/index.ts';

/** A main road of twelve pieces of 500 m to the east, and a side street at each junction. */
const PIECES = 12;
const junctions: Point[] = [
  ...Array.from({ length: PIECES + 1 }, (_, at): Point => [at * 500, 0]),
  ...Array.from({ length: PIECES + 1 }, (_, at): Point => [at * 500, 700]),
];
const side = (at: number) => PIECES * 2 + at;
const net = networkOf({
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
const forward = (road: number) => road * 2;
const main = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, at) => forward(from + at));

let count = 0;
/** A ride over whole roads, 100 m every 15 s, standing for 30 s at some metres from its start. */
function rideOver(ways: number[], more: Partial<Ride> = {}, halts: number[] = []): Ride {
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
    timeS += 15;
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

describe('finding routes in rides', () => {
  it('puts pieces together to a route that nobody rode as a whole', () => {
    const rides = [0, 1, 2].flatMap(() => [rideOver(main(0, 8)), rideOver(main(3, 12))]);
    const routes = discover(net, rides);
    expect(routes.map(({ ways }) => ways)).toEqual([main(0, 12)]);
    expect(routes[0]!.rides).toBe(6);
  });

  it('believes nobody alone, and no two either', () => {
    expect(discover(net, [rideOver(main(0, 12)), rideOver(main(0, 12))])).toEqual([]);
    // One long ride and three short ones prove only the short part.
    const rides = [rideOver(main(0, 12)), ...[1, 2, 3].map(() => rideOver(main(2, 8)))];
    expect(discover(net, rides).map(({ ways }) => ways)).toEqual([main(2, 8)]);
  });

  it('does not count one ride with a hole in it as two', () => {
    const [first, second] = [rideOver(main(0, 6)), rideOver(main(0, 6))];
    const twice = { ...first, pieces: [...first.pieces, ...first.pieces] };
    expect(discover(net, [twice, second])).toEqual([]);
  });

  it('keeps directions, vehicles and numbers apart', () => {
    const back = main(0, 8)
      .map((way) => way + 1)
      .reverse();
    const three = (ways: number[], more: Partial<Ride> = {}) =>
      [1, 2, 3].map(() => rideOver(ways, more));
    const routes = discover(net, [
      ...three(main(0, 8), { line: '5' }),
      ...three(back, { line: '5' }),
      ...three(main(0, 8), { kind: 'vikram' }),
    ]);
    expect(routes.map(({ kind, name, ways }) => [kind, name, ways[0]]).sort()).toEqual(
      [
        ['bus', '5', main(0, 8)[0]],
        ['bus', '5', back[0]],
        ['vikram', '', main(0, 8)[0]],
      ].sort(),
    );
  });

  it('outvotes a detour, and forgets a slip into a side street', () => {
    const slip = [...main(0, 5), forward(side(5)), forward(side(5)) + 1, ...main(5, 10)];
    const detour = [
      ...main(0, 4),
      forward(side(4)),
      forward(PIECES + 4),
      forward(side(5)) + 1,
      ...main(5, 10),
    ];
    const rides = [1, 2, 3, 4].map(() => rideOver(main(0, 10)));
    expect(discover(net, [...rides, rideOver(slip), rideOver(detour)])[0]!.ways).toEqual(
      main(0, 10),
    );
  });

  it('finds stops where people get on and off, and where most vehicles stand', () => {
    // Everybody halts after 2000 m. One of six waits at a red light after 3200 m.
    const rides = [1, 2, 3, 4, 5, 6].map((each) =>
      rideOver(main(0, 10), {}, each === 1 ? [2000, 3200] : [2000]),
    );
    const [route] = discover(net, rides);
    expect(route!.stops.map(({ atM }) => Math.round(atM / 50) * 50)).toEqual([0, 2000, 5000]);
    // 100 m in 15 s, and 30 s at the stop.
    expect(route!.timesS[2]).toBeCloseTo(50 * 15 + 30, -1);
  });
});

describe('what is published', () => {
  it('has the line and stops, and no single ride', () => {
    const rides = [35_000, 36_100, 47_000].map((startS, at) =>
      rideOver(main(0, 10), { startS, waitS: (at + 1) * 300 }),
    );
    const [route] = publish(net, discover(net, rides), (x, y) => [78 + x / 1e5, 30 + y / 1e5]);
    expect(route).toMatchObject({ lengthM: 5000, waitS: 600, rides: 3, seenS: [34_200, 47_700] });
    expect(route!.line).toEqual([
      [78, 30],
      [78.05, 30],
    ]);
    expect(route!.stops.at(-1)).toMatchObject({ at: [78.05, 30], index: 1 });
    expect(JSON.stringify(route)).not.toContain(rides[0]!.id);
  });

  it('leaves out only bends that cannot be seen', () => {
    const line: Point[] = [
      [0, 0],
      [50, 1],
      [100, 0],
      [100, 60],
    ];
    expect(simplified(line, 2)).toEqual([line[0], line[2], line[3]]);
  });
});
