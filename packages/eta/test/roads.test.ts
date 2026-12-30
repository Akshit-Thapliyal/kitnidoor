import { expect, it } from 'vitest';
import { measureLine } from '../src/line.ts';
import { borrowSpeeds, isNear } from '../src/roads.ts';
import { at } from './at.ts';

const always = (kmh: number | null) => Array.from({ length: 24 }, () => kmh);
const route = measureLine([at(0), at(2000)]);
const STOPS = [0, 1000, 2000];

it('takes the speed of the road under the route, for each hour', () => {
  const speeds = always(36);
  speeds[18] = 18;
  const { coverage, segments } = borrowSpeeds(route, STOPS, [
    { path: [at(-100, 5), at(2100, 5)], kmhByHour: speeds },
  ]);
  expect(coverage).toBe(1);
  expect(segments[0]?.[9]).toBeCloseTo(10, 6);
  expect(segments[0]?.[18]).toBeCloseTo(5, 6);
});

it('ignores the other direction, crossing roads and roads that are too far away', () => {
  const others = [
    { path: [at(2100, 5), at(-100, 5)], kmhByHour: always(36) },
    { path: [at(500, -300), at(500, 300)], kmhByHour: always(36) },
    { path: [at(-100, 60), at(2100, 60)], kmhByHour: always(36) },
  ];
  expect(borrowSpeeds(route, STOPS, others)).toMatchObject({ coverage: 0 });
});

it('adds up times, not speeds, where roads change', () => {
  const { segments } = borrowSpeeds(
    route,
    [0, 2000],
    [
      { path: [at(0), at(1000)], kmhByHour: always(36) },
      { path: [at(1000), at(2000)], kmhByHour: always(12) },
    ],
  );
  // 1000 m at 10 m/s and 1000 m at 3.33 m/s take 400 s.
  expect(2000 / (segments[0]?.[9] ?? 0)).toBeCloseTo(400, 0);
});

it('reports how much of the route is covered, and gaps in the hours', () => {
  const { coverage, segments } = borrowSpeeds(route, STOPS, [
    { path: [at(0), at(1000)], kmhByHour: always(null).with(9, 36) },
  ]);
  expect(coverage).toBeCloseTo(0.5, 1);
  expect(segments[0]?.[3]).toBeNull();
  expect(segments[1]?.[9]).toBeNull();
});

it('knows whether a city is near', () => {
  expect(isNear([at(0), at(2000)], at(5000), 4000)).toBe(true);
  expect(isNear([at(0), at(2000)], at(9000), 4000)).toBe(false);
});
