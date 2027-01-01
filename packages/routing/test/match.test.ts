import type { Point } from '@kitnidoor/map';
import { describe, expect, it } from 'vitest';
import { costsFor, drivesOf, Matcher, RoadIndex, type Fix } from '../src/index.ts';
import { chances, networkOf, ONE_WAY, roadBetween } from './helpers.ts';

/** A highway from west to east, a service road 18 m beside it, and a road to the north. */
const JUNCTIONS: Point[] = [
  [0, 0],
  [1000, 0],
  [2000, 0],
  [0, 18],
  [1000, 18],
  [2000, 18],
  [1000, 800],
];
const net = networkOf({
  junctions: JUNCTIONS,
  roads: [
    roadBetween(JUNCTIONS, 0, 1, { kind: 'trunk' }),
    roadBetween(JUNCTIONS, 1, 2, { kind: 'trunk' }),
    roadBetween(JUNCTIONS, 3, 4, { kind: 'service' }),
    roadBetween(JUNCTIONS, 5, 4, { kind: 'service', allows: ONE_WAY }),
    roadBetween(JUNCTIONS, 4, 6),
  ],
});
const matcher = new Matcher(net, new RoadIndex(net), costsFor(net, 'car'));
const fix = (x: number, y: number, timeS: number, accuracyM = 10): Fix => ({
  at: [x, y],
  timeS,
  accuracyM,
});
const roadsOf = (fixes: Fix[]) =>
  matcher.match(fixes).map(({ path }) => path.ways.map((way) => way >> 1));

describe('matching a ride to roads', () => {
  it('stays on the highway though some fixes are nearer to the service road', () => {
    const errors = [2, -4, 13, 14, 3, -2, 12, -6, 1, 4];
    const fixes = errors.map((error, step) => fix(100 + step * 200, error, step * 15));
    expect(roadsOf(fixes)).toEqual([[0, 1]]);
  });

  it('follows a turn that no fix shows', () => {
    expect(
      roadsOf([fix(600, 20, 0), fix(800, 19, 15), fix(1003, 250, 60), fix(998, 500, 80)]),
    ).toEqual([[2, 4]]);
  });

  it('never drives a one-way road the wrong way', () => {
    // From west to east on the service road is not allowed, so it must have been the highway.
    const fixes = [1100, 1300, 1500, 1700].map((x, step) => fix(x, 17, step * 15));
    expect(roadsOf(fixes)).toEqual([[1]]);
  });

  it('leaves out a jump that nobody can drive', () => {
    const fixes = [fix(100, 0, 0), fix(300, 0, 15), fix(1000, 790, 18), fix(500, 0, 30)];
    expect(roadsOf(fixes)).toEqual([[0]]);
  });

  it('starts anew after a long silence instead of guessing', () => {
    const fixes = [fix(100, 0, 0), fix(300, 0, 15), fix(1700, 0, 700), fix(1900, 0, 715)];
    expect(roadsOf(fixes)).toEqual([[0], [1]]);
  });

  it('finds nothing far from every road, or for a single fix', () => {
    expect(matcher.match([])).toEqual([]);
    expect(matcher.match([fix(100, 0, 0)])).toEqual([]);
    expect(matcher.match([fix(500, 400, 0), fix(520, 400, 5)])).toEqual([]);
  });

  it('never goes backwards on a road while the bus waits', () => {
    const chance = chances(3);
    const waiting = Array.from({ length: 30 }, (_, step) =>
      fix(500 + chance() * 16 - 8, chance() * 16 - 8, 30 + step * 10),
    );
    const [ride] = matcher.match([fix(200, 0, 0), ...waiting, fix(900, 0, 360)]);
    const driven = ride!.placed.map(({ drivenM }) => drivenM);
    expect(driven).toEqual(driven.toSorted((a, b) => a - b));
    expect(driven.at(-1)).toBeGreaterThan(690);
    expect(driven.at(-1)).toBeLessThan(790);
  });
});

describe('times by road', () => {
  it('gives each road its own time', () => {
    // 10 m/s on the first road, 5 m/s on the second.
    const fixes = [0, 250, 500, 750, 1000].map((x) => fix(x, 0, x / 10));
    fixes.push(...[1250, 1500, 1750, 2000].map((x) => fix(x, 0, 100 + (x - 1000) / 5)));
    const [ride] = matcher.match(fixes);
    const drives = drivesOf(net, ride!);
    expect(drives.map(({ way }) => way)).toEqual([0, 2]);
    expect(drives[0]!.lengthM / drives[0]!.seconds).toBeCloseTo(10, 0);
    expect(drives[1]!.lengthM / drives[1]!.seconds).toBeCloseTo(5, 0);
  });
});
