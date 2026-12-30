import { expect, it } from 'vitest';
import type { Route, Trip } from '../src/archive.ts';
import { cleanTimes, hasWrongPlace } from '../src/clean.ts';
import { borrowFromOthers, gain, learned, sample, summarise, timetable } from '../src/score.ts';

const START = Date.parse('2026-11-04T03:00:00Z');
const at = (seconds: number) => START + seconds * 1000;

/** Stops 1 km apart, planned 120 s apart. The trip needs these seconds for each piece. */
const route = (id: string, places: string[], trips: Trip[] = []): Route => ({
  id,
  places: places.map((_, index) => [80 + index / 100, 16]),
  names: places,
  stops: places.map((place, index) => ({
    place,
    distanceM: index * 1000,
    plannedOffsetS: index * 120,
  })),
  trips,
});
const trip = (pieces: number[], day = '2026-11-04'): Trip => {
  let seconds = 0;
  const reached = pieces.map((piece) => (seconds += piece));
  const times = [0, ...reached].map((one) => ({ arrivedMs: at(one), departedMs: at(one) }));
  return { day, startMs: START, times };
};

it('drops times that run backwards, thin trips and trips with a wrong clock', () => {
  const row = (seen: number | null, planned = 0) => {
    const ms = seen === null ? null : at(seen);
    return { plannedMs: at(planned), arrivedMs: ms, departedMs: ms };
  };
  const backwards = cleanTimes([row(0), row(100), row(50), row(200)]);
  expect(backwards).toMatchObject({ reason: null, droppedTimes: 1 });
  expect(backwards.times[2]).toEqual({ arrivedMs: null, departedMs: null });
  expect(cleanTimes([row(0), row(null), row(null)]).reason).toBe('fewStops');
  expect(cleanTimes([row(0), row(6000)]).reason).toBe('wrongClock');
});

it('finds a stop that no bus could reach in time', () => {
  const { stops } = route('r', ['a', 'b', 'c']);
  expect(hasWrongPlace(stops)).toBe(false);
  expect(hasWrongPlace([...stops, { distanceM: 6000, plannedOffsetS: 360 }])).toBe(true);
});

it('counts the error of each later stop that was reached within 20 minutes', () => {
  const line = route('r', ['a', 'b', 'c']);
  const samples = sample(line, [trip([150, 1300])], timetable(line));
  // From a to b. From a to c and from b to c took longer than 20 minutes.
  expect(samples).toEqual([{ route: 'r', predictedS: 120, actualS: 150 }]);
  expect(summarise(samples)).toMatchObject({ all: 30, upTo5: 30 });
});

it('never uses the future of the trip that it predicts', () => {
  const line = route('r', ['a', 'b', 'c', 'd']);
  const past = [trip([100, 100, 100]), trip([100, 100, 100])];
  const predict = (pieces: number[]) =>
    sample(line, [trip(pieces)], learned(line, past)).filter(({ actualS }) => actualS === 80);
  // The first piece took 80 s in both. What happened later must not change that prediction.
  expect(predict([80, 100, 100])[0]).toEqual(predict([80, 500, 600])[0]);
});

it('gives the same interval every time, and one that holds a clear win', () => {
  const ours = ['a', 'b', 'c'].map((id) => ({ route: id, predictedS: 100, actualS: 110 }));
  const theirs = ours.map((one) => ({ ...one, predictedS: 60 }));
  expect(gain(ours, theirs)).toEqual({ low: 40, high: 40 });
  expect(gain(ours, theirs)).toEqual(gain(ours, theirs));
});

it('borrows speeds only from other routes, and only from learning days', () => {
  const days = new Set(['2026-11-04']);
  const mine = route('mine', ['a', 'b', 'c', 'd', 'e'], [trip([10, 10, 10, 10])]);
  const other = route('other', ['x', 'b', 'c', 'y'], [trip([50, 200, 50])]);
  const { coverage, segments } = borrowFromOthers(mine, [mine, other], days);
  expect(coverage).toBe(0.25);
  // 1000 m in 200 s, at 8 am in India.
  expect(segments[1]?.[8]).toBe(5);
  expect(segments[0]?.[8]).toBeNull();
  const nearlyMine = route('copy', ['a', 'b', 'c', 'd'], [trip([50, 50, 50])]);
  expect(borrowFromOthers(mine, [nearlyMine], days).coverage).toBe(0);
  const later = route('later', ['x', 'b', 'c', 'y'], [trip([50, 200, 50], '2026-11-09')]);
  expect(borrowFromOthers(mine, [later], days).segments[1]?.[8]).toBeNull();
});
