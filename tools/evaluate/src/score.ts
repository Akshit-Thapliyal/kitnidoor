import {
  averageSpeedMps,
  distanceBetweenM,
  expectTimes,
  learnHistory,
  localClock,
  median,
  paceOf,
  predictFromTimes,
  SETTINGS,
  timeBucket,
  type Expected,
  type History,
  type PastTrip,
  type RoadSpeeds,
  type Settings,
} from '@kitnidoor/eta';
import type { Route, Trip } from './archive.ts';

export const TIME_ZONE = 'Asia/Kolkata';
const HORIZON_S = 20 * 60;
const STRAIGHT_LINE_MPS = 20 / 3.6;

/** What was known when a bus left a stop, and when it really reached a later one. */
export interface Sample {
  route: string;
  predictedS: number;
  actualS: number;
}
export type Predictor = (trip: Trip, stop: number, atMs: number) => (later: number) => number;

const toPast = ({ startMs, times }: Trip): PastTrip => ({
  bucket: timeBucket(new Date(startMs), TIME_ZONE),
  times,
});
const learnFrom = (route: Route, trips: Trip[]) =>
  learnHistory(trips.map(toPast), route.stops.length);

export function straightLine(route: Route): Predictor {
  return (_, stop) => (later) => {
    const [from, to] = [route.places[stop], route.places[later]];
    return from && to ? distanceBetweenM(from, to) / STRAIGHT_LINE_MPS : 0;
  };
}

export function averageSpeed(route: Route): Predictor {
  const mps = averageSpeedMps(route.stops);
  const distance = (stop: number) => route.stops[stop]?.distanceM ?? 0;
  return (_, stop) => (later) => (distance(later) - distance(stop)) / mps;
}

export function timetable(route: Route): Predictor {
  const planned = (stop: number) => route.stops[stop]?.plannedOffsetS ?? 0;
  return (_, stop) => (later) => planned(later) - planned(stop);
}

/** Learning is slow and does not depend on the settings, so it is done once for the same trips. */
const histories = new WeakMap<Trip[], History>();
function historyOf(route: Route, trips: Trip[]): History {
  const known = histories.get(trips) ?? learnFrom(route, trips);
  histories.set(trips, known);
  return known;
}

/** Method D. With `plain` it is method C: the medians of all trips and nothing else. */
export function learned(
  route: Route,
  trips: Trip[],
  settings = SETTINGS,
  { roads = null, plain = false }: { roads?: RoadSpeeds | null; plain?: boolean } = {},
): Predictor {
  const history = historyOf(route, trips);
  const known = new Map<string, Expected>();
  const used: Settings = plain ? { ...settings, trust: 0, minPace: 1, maxPace: 1 } : settings;
  return (trip, stop, atMs) => {
    const now = new Date(atMs);
    const { hour } = localClock(now, TIME_ZONE);
    const bucket = plain ? 'any' : timeBucket(now, TIME_ZONE);
    const key = `${bucket}/${hour}`;
    let expected = known.get(key);
    if (!expected) {
      expected = expectTimes({ stops: route.stops, history, roads, bucket, hour, settings: used });
      known.set(key, expected);
    }
    const predictions = predictFromTimes(route.stops, expected, {
      // Just past the stop, because it has left it.
      distanceM: (route.stops[stop]?.distanceM ?? 0) + 0.001,
      measuredAgoS: 0,
      waitS: 0,
      pace: paceOf(expected, trip.times.slice(0, stop + 1), used),
    });
    const byStop = new Map(predictions.map(({ stopIndex, etaS }) => [stopIndex, etaS]));
    return (later) => byStop.get(later) ?? 0;
  };
}

/**
 * Each time a bus leaves a stop, predicts every later stop within 20 minutes. Errors are counted
 * by the real time, so that every method is asked the same. Ranges are counted by the predicted
 * time, because that is all the app knows.
 */
export function sample(
  route: Route,
  trips: Trip[],
  predict: Predictor,
  within: 'actual' | 'predicted' = 'actual',
): Sample[] {
  return trips.flatMap((trip) =>
    trip.times.flatMap(({ departedMs }, stop) => {
      if (departedMs === null) return [];
      let at: ((later: number) => number) | null = null;
      return trip.times.slice(stop + 1).flatMap(({ arrivedMs }, index) => {
        if (arrivedMs === null) return [];
        const actualS = (arrivedMs - departedMs) / 1000;
        if (within === 'actual' && actualS > HORIZON_S) return [];
        at ??= predict(trip, stop, departedMs);
        const predictedS = at(stop + 1 + index);
        if (within === 'predicted' && predictedS > HORIZON_S) return [];
        return [{ route: route.id, predictedS, actualS }];
      });
    }),
  );
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
export const quantile = (values: number[], share: number) =>
  values.toSorted((a, b) => a - b)[Math.floor(share * (values.length - 1))] ?? 0;
const errorsOf = (samples: Sample[]) =>
  samples.map(({ predictedS, actualS }) => Math.abs(predictedS - actualS));

export const meanError = (samples: Sample[]) => mean(errorsOf(samples));

export function summarise(samples: Sample[]) {
  const between = (from: number, to: number) =>
    meanError(samples.filter(({ actualS }) => actualS > from * 60 && actualS <= to * 60));
  return {
    all: meanError(samples),
    p90: quantile(errorsOf(samples), 0.9),
    upTo5: between(-1, 5),
    upTo10: between(5, 10),
    upTo20: between(10, 20),
  };
}

/** A small generator with a fixed start, so that two runs give the same interval. */
function randomFrom(seed: number) {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

/** The 95% interval of how much smaller the error of `ours` is, drawing whole routes again. */
export function gain(ours: Sample[], theirs: Sample[]): { low: number; high: number } {
  const sums = new Map<string, { ours: number; theirs: number; count: number }>();
  for (const [index, error] of errorsOf(ours).entries()) {
    const id = ours[index]?.route ?? '';
    const other = theirs[index];
    if (!other) throw new Error('Both methods must predict the same arrivals');
    const sum = sums.get(id) ?? { ours: 0, theirs: 0, count: 0 };
    sum.ours += error;
    sum.theirs += Math.abs(other.predictedS - other.actualS);
    sum.count += 1;
    sums.set(id, sum);
  }
  const routes = [...sums.values()];
  const random = randomFrom(1);
  const differences = Array.from({ length: 1000 }, () => {
    let total = 0;
    let count = 0;
    for (let draw = 0; draw < routes.length; draw += 1) {
      const route = routes[Math.floor(random() * routes.length)];
      if (!route) continue;
      total += route.theirs - route.ours;
      count += route.count;
    }
    return total / count;
  });
  return { low: quantile(differences, 0.025), high: quantile(differences, 0.975) };
}

/**
 * Usual speeds between two neighbouring stops, from other routes on learning days. Routes that
 * share more than half of their pieces with this one are nearly the same route and do not count.
 */
export function borrowFromOthers(route: Route, all: Route[], days: Set<string>): RoadSpeeds {
  const piecesOf = ({ stops }: Route) =>
    stops.slice(1).map(({ place }, index) => `${stops[index]?.place ?? ''}>${place}`);
  const own = piecesOf(route);
  const samples = new Map<string, { hour: number; seconds: number }[]>(own.map((id) => [id, []]));
  for (const other of all) {
    const pieces = piecesOf(other);
    const shared = pieces.filter((id) => samples.has(id));
    if (shared.length === 0 || shared.length > Math.min(own.length, pieces.length) / 2) continue;
    for (const trip of other.trips) {
      if (!days.has(trip.day)) continue;
      for (const [index, id] of pieces.entries()) {
        // With the time at the stop, because the open road speeds include it too.
        const left = trip.times[index]?.arrivedMs ?? trip.times[index]?.departedMs ?? null;
        const reached = trip.times[index + 1]?.arrivedMs ?? null;
        if (left === null || reached === null || reached <= left) continue;
        const { hour } = localClock(new Date(left), TIME_ZONE);
        samples.get(id)?.push({ hour, seconds: (reached - left) / 1000 });
      }
    }
  }
  let knownM = 0;
  const segments = own.map((id, index) => {
    const lengthM = (route.stops[index + 1]?.distanceM ?? 0) - (route.stops[index]?.distanceM ?? 0);
    const found = samples.get(id) ?? [];
    if (found.length > 0) knownM += lengthM;
    return Array.from({ length: 24 }, (_, hour) => {
      const seconds = median(found.filter((one) => one.hour === hour).map((one) => one.seconds));
      return seconds && lengthM > 0 ? lengthM / seconds : null;
    });
  });
  return { coverage: knownM / (route.stops.at(-1)?.distanceM || 1), segments };
}
