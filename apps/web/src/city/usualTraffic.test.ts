import type { Point } from '@kitnidoor/map';
import { networkOf, roadBetween } from '../../../../packages/routing/test/helpers.ts';
import { costsFor, RoadIndex, Router, routesBetween } from '@kitnidoor/routing';
import { paceToText } from '@kitnidoor/transit';
import { describe, expect, it } from 'vitest';
import { movedLeft, UsualTraffic } from './usualTraffic.ts';

// Two ways from west to east: the straight one is shorter, the other goes around.
const at: Point[] = [
  [0, 0],
  [400, 0],
  [2400, 0],
  [2800, 0],
  [400, 500],
  [2400, 500],
];
const pairs = [
  [0, 1],
  [1, 2],
  [2, 3],
  [1, 4],
  [4, 5],
  [5, 2],
] as const;
const net = networkOf({
  junctions: at,
  roads: pairs.map(([from, to]) => roadBetween(at, from, to)),
});
const router = new Router(net);
const index = new RoadIndex(net);
const straight = 1 * 2;
const busyAt = (hour: number, pace: number) =>
  Array.from({ length: 24 }, (_, each) => (each < 6 ? null : each === hour ? pace : 1));
const traffic = new UsualTraffic(net, {
  key: 'test',
  ways: [[straight, paceToText({ way: straight, calm: 1, byHour: busyAt(18, 3) })]],
});
const wayAt = (hour: number, by: 'car' | 'foot' = 'car') => {
  const costs = by === 'foot' ? costsFor(net, 'foot') : traffic.costsAt(by, hour);
  const found = routesBetween(router, index, costs, [10, 0], [2790, 0]);
  if (!Array.isArray(found)) throw new Error(found);
  return traffic.describe(found[0]!, by, hour);
};

describe('usual traffic on a way', () => {
  it('goes around the busy road only in its busy hour', () => {
    expect(wayAt(12).line.every(([, y]) => Math.abs(y) < 1)).toBe(true);
    expect(wayAt(18).line.some(([, y]) => y > 400)).toBe(true);
    // At night no ride has shown the road, so the clear way is expected.
    expect(wayAt(3).line.every(([, y]) => Math.abs(y) < 1)).toBe(true);
  });

  it('tells how long the same way takes at each hour', () => {
    const { byHour, seconds, knownShare } = wayAt(12);
    expect(byHour).toHaveLength(24);
    expect(byHour![12]).toBeCloseTo(seconds, 0);
    expect(byHour![18]! / byHour![12]!).toBeGreaterThan(1.8);
    expect(knownShare).toBeCloseTo(2000 / 2800, 1);
  });

  it('does not slow down people on foot', () => {
    expect(wayAt(18, 'foot')).toMatchObject({ slow: [], byHour: null, knownShare: 0 });
  });

  it('colours roads by how much slower they are than in their calm hours', () => {
    const linesAt = (hour: number) => traffic.roadsAt(hour).map(({ lines }) => lines.length);
    expect(linesAt(12)).toEqual([1, 0, 0]);
    expect(linesAt(18)).toEqual([0, 0, 1]);
    expect(linesAt(3)).toEqual([0, 0, 0]);
  });

  it('draws each direction on its own side: left, as India drives', () => {
    const line: Point[] = [
      [0, 0],
      [100, 0],
    ];
    expect(movedLeft(line, 3)).toEqual([
      [0, 3],
      [100, 3],
    ]);
  });
});
