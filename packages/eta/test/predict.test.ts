import { expect, it } from 'vitest';
import { averageSpeedMps, errorAt, withRange } from '../src/predict.ts';

const stops = [
  { distanceM: 0, plannedOffsetS: 0 },
  { distanceM: 1500, plannedOffsetS: 200 },
  { distanceM: 3000, plannedOffsetS: 600 },
];

it('uses the speed of the timetable, within what a bus can do', () => {
  expect(averageSpeedMps(stops)).toBe(5);
  expect(averageSpeedMps(stops.map((stop) => ({ ...stop, plannedOffsetS: null })))).toBe(5);
  expect(averageSpeedMps([stops[0]!, { distanceM: 90_000, plannedOffsetS: 60 }])).toBeCloseTo(
    16.67,
    1,
  );
  expect(averageSpeedMps([])).toBe(5);
});

it('reads measured errors between two points, and beyond the last one in proportion', () => {
  // Measured at 60, 210, 450, 750 and 1050 seconds.
  const errors = [10, 40, 40, 100, 200];
  expect(errorAt(errors, 0)).toBe(10);
  expect(errorAt(errors, 135)).toBe(25);
  expect(errorAt(errors, 750)).toBe(100);
  expect(errorAt(errors, 2100)).toBe(400);
});

it('gives a range that holds the time itself, and never starts in the past', () => {
  const same = (value: number) => [value, value, value, value, value];
  const errors = { p10: same(-90), p20: same(-50), p80: same(80) };
  expect(withRange(300, errors)).toEqual({ etaS: 300, earliestS: 250, latestS: 380, leaveS: 210 });
  expect(withRange(30, errors)).toEqual({ etaS: 30, earliestS: 0, latestS: 110, leaveS: 0 });
  const allLate = { p10: same(5), p20: same(10), p80: same(80) };
  expect(withRange(300, allLate)).toMatchObject({ earliestS: 300, leaveS: 300 });
});
