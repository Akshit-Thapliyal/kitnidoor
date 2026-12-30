import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { ERROR_AT_S, SETTINGS, type Settings } from '@kitnidoor/eta';
import { LEARN, VALIDATE, type Archive } from './archive.ts';
import {
  averageSpeed,
  learned,
  meanError,
  quantile,
  sample,
  straightLine,
  timetable,
} from './score.ts';

const ERRORS_FILE = path.resolve(import.meta.dirname, '../../../packages/eta/src/errors.ts');
/** The predicted minutes around each entry of `ERROR_AT_S`. */
export const BANDS: [number, number][] = [
  [0, 2],
  [2, 5],
  [5, 10],
  [10, 15],
  [15, 20],
];

/** Chooses the settings and measures the ranges. It never looks at a test day. */
export function tune({ chosen }: Archive): void {
  const parts = chosen.map((route) => ({
    route,
    learn: route.trips.filter(({ day }) => LEARN.includes(day)),
    check: route.trips.filter(({ day }) => VALIDATE.includes(day)),
  }));
  const score = (settings: Settings, plain = false) =>
    meanError(
      parts.flatMap(({ route, learn, check }) =>
        sample(route, check, learned(route, learn, settings, { plain })),
      ),
    );
  console.log('Mean error on validation days, in seconds');
  for (const [name, method] of Object.entries({ A: straightLine, B: averageSpeed, T: timetable })) {
    const error = meanError(
      parts.flatMap(({ route, check }) => sample(route, check, method(route))),
    );
    console.log(`  ${name} ${error.toFixed(1)}`);
  }
  console.log(`  C ${score(SETTINGS, true).toFixed(1)}`);

  let best = SETTINGS;
  let bestError = score(best);
  console.log(`  D ${bestError.toFixed(1)} with the settings of the app`);
  const attempt = (change: Partial<Settings>) => {
    const candidate = { ...best, ...change };
    const error = score(candidate);
    // A smaller gain than this is noise.
    if (error >= bestError - 0.2) return;
    console.log(`  D ${error.toFixed(1)} with ${JSON.stringify(change)}`);
    best = candidate;
    bestError = error;
  };
  for (const trust of [0.5, 1, 2, 5, 10]) attempt({ trust });
  for (const minPace of [0.6, 0.7, 0.8, 0.9, 1])
    for (const maxPace of [1, 1.1, 1.25, 1.5]) attempt({ minPace, maxPace });
  for (const paceSegments of [1, 2, 3, 5]) attempt({ paceSegments });
  for (const dwellS of [15, 30, 45]) attempt({ dwellS });
  console.log(best === SETTINGS ? 'The settings of the app are the best ones.' : best);

  const measure = (tripsOf: (part: (typeof parts)[number]) => (typeof parts)[number]['learn']) => {
    const samples = parts.flatMap((part) =>
      sample(part.route, part.check, learned(part.route, tripsOf(part), best), 'predicted'),
    );
    const perBand = (share: number) =>
      BANDS.map(([from, to]) => {
        const band = samples.filter((s) => s.predictedS >= from * 60 && s.predictedS < to * 60);
        return Math.round(
          quantile(
            band.map((s) => s.actualS - s.predictedS),
            share,
          ),
        );
      });
    return { p10: perBand(0.1), p20: perBand(0.2), p80: perBand(0.8) };
  };
  const errors = { learned: measure(({ learn }) => learn), newRoute: measure(() => []) };
  console.log(errors);
  const rows = Object.entries(errors).map(
    ([name, { p10, p20, p80 }]) =>
      `  ${name}: {\n    p10: [${p10.join(', ')}],\n    p20: [${p20.join(', ')}],\n    p80: [${p80.join(', ')}],\n  },\n`,
  );
  writeFileSync(
    ERRORS_FILE,
    `// Written by \`npm run eta:evaluate -- --tune\`. Do not edit by hand.\n
/** The predicted seconds that the measured errors below belong to. */
export const ERROR_AT_S = [${ERROR_AT_S.join(', ')}];

/** Real minus predicted time on validation days, in seconds. */
export const ERRORS = {\n${rows.join('')}};\n`,
  );
}
