import { expect, it } from 'vitest';
import { averageSpeedMps, predictByDistance } from '../src/predict.ts';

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

it('predicts only the stops ahead, and counts the age of the measurement', () => {
  expect(predictByDistance(stops, 1000, 20)).toEqual([
    { stopIndex: 1, etaS: 80, earliestS: 20, latestS: 140 },
    { stopIndex: 2, etaS: 380, earliestS: 285, latestS: 475 },
  ]);
  expect(predictByDistance(stops, 1500, 0)[0]?.etaS).toBe(0);
  expect(predictByDistance(stops, 2990, 600)[0]?.etaS).toBe(0);
});
