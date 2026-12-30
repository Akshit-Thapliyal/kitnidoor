import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { ERRORS, withRange, type MeasuredErrors } from '@kitnidoor/eta';
import { LEARN, TEST, VALIDATE, type Archive, type Route, type Trip } from './archive.ts';
import {
  averageSpeed,
  borrowFromOthers,
  gain,
  learned,
  meanError,
  sample,
  straightLine,
  summarise,
  timetable,
  type Predictor,
  type Sample,
} from './score.ts';

const RESULTS_FILE = path.resolve(import.meta.dirname, '../results.json');
const TRIP_COUNTS = [0, 5, 10, 20, 40, null];
const WITHIN_FULL = 1.1;

const round = (value: number, digits = 1) => Number(value.toFixed(digits));
const rounded = <T extends Record<string, number>>(values: T) =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, round(value)])) as T;

/** Scores the test days once, with the settings and ranges that the app uses. */
export function scoreTestDays({ all, chosen, ...counts }: Archive) {
  const learnDays = new Set([...LEARN, ...VALIDATE]);
  const parts = chosen.map((route) => ({
    route,
    learn: route.trips.filter(({ day }) => learnDays.has(day)),
    test: route.trips.filter(({ day }) => TEST.includes(day)),
    roads: borrowFromOthers(route, all, learnDays),
  }));
  type Part = (typeof parts)[number];
  const run = (method: (part: Part) => Predictor, within?: 'actual' | 'predicted') =>
    parts.flatMap((part) => sample(part.route, part.test, method(part), within));

  const samples = {
    A: run(({ route }) => straightLine(route)),
    B: run(({ route }) => averageSpeed(route)),
    T: run(({ route }) => timetable(route)),
    C: run(({ route, learn }) => learned(route, learn, undefined, { plain: true })),
    D: run(({ route, learn }) => learned(route, learn)),
  };
  const methods = Object.fromEntries(
    Object.entries(samples).map(([name, own]) => [name, rounded(summarise(own))]),
  );
  const gains = Object.fromEntries(
    (['A', 'B', 'T', 'C'] as const).map((name) => [name, rounded(gain(samples.D, samples[name]))]),
  );

  // The first N trips of each route, as if it had just started.
  const take = (trips: Trip[], count: number | null) =>
    count === null ? trips : trips.slice(0, count);
  const curveOf = (some: Part[]) =>
    TRIP_COUNTS.map((trips) => {
      const errorWith = (canBorrow: boolean) =>
        round(
          meanError(
            some.flatMap(({ route, learn, test, roads }) =>
              sample(
                route,
                test,
                learned(route, take(learn, trips), undefined, { roads: canBorrow ? roads : null }),
              ),
            ),
          ),
        );
      return { trips, distance: errorWith(false), roads: errorWith(true) };
    });
  const curve = curveOf(parts);
  const fullError = curve.at(-1)?.distance ?? 0;
  const reliableTrips =
    curve.find(({ distance }) => distance <= fullError * WITHIN_FULL)?.trips ?? null;
  const covered = parts.filter(({ roads }) => roads.coverage >= 0.5);

  const checkRange = (own: Sample[], errors: MeasuredErrors) => {
    const ranges = own.map(({ predictedS, actualS }) => ({
      ...withRange(predictedS, errors),
      actualS,
    }));
    const share = (test: (one: (typeof ranges)[number]) => boolean) =>
      round((100 * ranges.filter(test).length) / ranges.length);
    const caught = ranges.filter(({ actualS, leaveS }) => actualS >= leaveS);
    return {
      inRangePercent: share((one) => one.actualS >= one.earliestS && one.actualS <= one.latestS),
      caughtPercent: share((one) => one.actualS >= one.leaveS),
      meanWaitS: round(
        caught.reduce((sum, one) => sum + one.actualS - one.leaveS, 0) / caught.length,
      ),
    };
  };
  const noTrips = ({ route }: { route: Route }) => learned(route, []);
  const results = {
    counts: {
      ...counts,
      routes: chosen.length,
      learnTrips: parts.reduce((sum, { learn }) => sum + learn.length, 0),
      testTrips: parts.reduce((sum, { test }) => sum + test.length, 0),
      predictions: samples.D.length,
    },
    methods,
    gains,
    newRoute: {
      curve,
      reliableTrips,
      coveredRoutes: covered.length,
      coveredCurve: covered.length ? curveOf(covered) : [],
    },
    ranges: {
      learned: checkRange(
        run(({ route, learn }) => learned(route, learn), 'predicted'),
        ERRORS.learned,
      ),
      newRoute: checkRange(run(noTrips, 'predicted'), ERRORS.newRoute),
    },
  };
  writeFileSync(RESULTS_FILE, `${JSON.stringify(results, null, 2)}\n`);
  return results;
}
