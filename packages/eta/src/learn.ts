import {
  averageSpeedMps,
  withRange,
  type MeasuredErrors,
  type PlannedStop,
  type Prediction,
} from './predict.ts';
import type { RoadSpeeds } from './roads.ts';
import { localClock } from './schedule.ts';

/** When a bus was at a stop. A time is null if it is unknown or was worked out from a long gap. */
export interface StopTimes {
  arrivedMs: number | null;
  departedMs: number | null;
}
/** The stops of a trip in order. */
export type TripTimes = readonly StopTimes[];

export interface PastTrip {
  /** Which kind of time it was, from `timeBucket`. */
  bucket: string;
  times: TripTimes;
}

export interface Settings {
  /** History counts as much as the fallback after this many trips. */
  trust: number;
  /** The limits of the pace of this trip. 0.9 means 10% less time than usual. */
  minPace: number;
  maxPace: number;
  /** How many finished pieces of road the pace looks back at. */
  paceSegments: number;
  /** Seconds at a stop, until some have been measured. */
  dwellS: number;
  /** Borrowed speeds are used only if they cover this share of the route. */
  minRoadCoverage: number;
}

/**
 * Chosen on validation days with `npm run eta:evaluate -- --tune`. The highest pace is 1 because
 * one slow piece says almost nothing about the next: usually it was a stop or a red light.
 */
export const SETTINGS: Settings = {
  trust: 1,
  minPace: 0.9,
  maxPace: 1,
  paceSegments: 3,
  dwellS: 15,
  minRoadCoverage: 0.5,
};

/** Trips until a new route is reliable, as measured in docs/eta-results.md. */
export const RELIABLE_TRIPS = 20;

/** Traffic repeats by time of day and differs at weekends. More buckets would each learn slower. */
export function timeBucket(at: Date, timeZone: string): string {
  const { hour, weekday } = localClock(at, timeZone);
  const part =
    hour >= 7 && hour < 11
      ? 'morning'
      : hour >= 11 && hour < 16
        ? 'midday'
        : hour >= 16 && hour < 21
          ? 'evening'
          : 'night';
  return `${weekday >= 6 ? 'weekend' : 'weekday'}-${part}`;
}

export interface Samples {
  all: readonly number[];
  byBucket: ReadonlyMap<string, readonly number[]>;
}

export interface History {
  tripCount: number;
  /** Seconds from leaving a stop to reaching the next one. Entry 0 starts at the first stop. */
  travel: readonly Samples[];
  /** Seconds at each stop. */
  dwell: readonly Samples[];
}

export function median(values: readonly number[]): number | null {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  const upper = sorted[Math.floor(middle)];
  if (upper === undefined) return null;
  return Number.isInteger(middle) ? ((sorted[middle - 1] ?? upper) + upper) / 2 : upper;
}

function collect(
  trips: readonly PastTrip[],
  measure: (times: TripTimes) => number | null,
): Samples {
  const all: number[] = [];
  const byBucket = new Map<string, number[]>();
  for (const { bucket, times } of trips) {
    const seconds = measure(times);
    if (seconds === null || seconds < 0) continue;
    all.push(seconds);
    byBucket.set(bucket, [...(byBucket.get(bucket) ?? []), seconds]);
  }
  return { all, byBucket };
}

const secondsBetween = (from: number | null | undefined, to: number | null | undefined) =>
  from == null || to == null ? null : (to - from) / 1000;

const travelTime = (times: TripTimes, segment: number) =>
  secondsBetween(times[segment]?.departedMs, times[segment + 1]?.arrivedMs);

export function learnHistory(trips: readonly PastTrip[], stopCount: number): History {
  return {
    // A trip that ended before the second stop taught nothing about travel times.
    tripCount: trips.filter(({ times }) =>
      times.some((_, segment) => travelTime(times, segment) !== null),
    ).length,
    travel: Array.from({ length: Math.max(0, stopCount - 1) }, (_, segment) =>
      collect(trips, (times) => travelTime(times, segment)),
    ),
    dwell: Array.from({ length: stopCount }, (_, stop) =>
      collect(trips, (times) => secondsBetween(times[stop]?.arrivedMs, times[stop]?.departedMs)),
    ),
  };
}

/** The more samples there are, the more their median counts against the fallback. */
function blend(samples: readonly number[], fallback: number, trust: number): number {
  const middle = median(samples);
  if (middle === null) return fallback;
  const weight = samples.length / (samples.length + trust);
  return weight * middle + (1 - weight) * fallback;
}

/** From coarse to fine: the fallback, then every trip, then trips at the same kind of time. */
const refine = (samples: Samples | undefined, bucket: string, fallback: number, trust: number) =>
  blend(samples?.byBucket.get(bucket) ?? [], blend(samples?.all ?? [], fallback, trust), trust);

export interface Expected {
  travelS: number[];
  dwellS: number[];
  /** What the times without own history came from. */
  basis: 'roads' | 'distance';
}

/** How long each piece of the route should take around this time, before looking at this trip. */
export function expectTimes(input: {
  stops: readonly PlannedStop[];
  history: History | null;
  roads: RoadSpeeds | null;
  bucket: string;
  hour: number;
  settings?: Settings;
}): Expected {
  const { stops, history, roads, bucket, hour, settings = SETTINGS } = input;
  const averageMps = averageSpeedMps(stops);
  const useRoads = roads !== null && roads.coverage >= settings.minRoadCoverage;
  const travelS = stops.slice(1).map(({ distanceM }, segment) => {
    const lengthM = distanceM - (stops[segment]?.distanceM ?? 0);
    const roadMps = useRoads ? roads.segments[segment]?.[hour] : null;
    // A borrowed speed includes the stops of city buses, so no dwell is taken off or added here.
    return refine(
      history?.travel[segment],
      bucket,
      lengthM / (roadMps ?? averageMps),
      settings.trust,
    );
  });
  const dwellS = stops.map((_, stop) => {
    // Waiting at the first stop follows the timetable, which `waitS` covers.
    if (stop === 0) return 0;
    // The average speed of method B already includes stopping, so only measured dwell counts.
    const samples = history?.dwell[stop];
    return samples?.all.length ? refine(samples, bucket, settings.dwellS, settings.trust) : 0;
  });
  return { travelS, dwellS, basis: useRoads ? 'roads' : 'distance' };
}

/** How this trip compares with what was expected: 1.2 means that it takes 20% longer. */
export function paceOf(expected: Expected, times: TripTimes, settings = SETTINGS): number {
  let actualS = 0;
  let expectedS = 0;
  let counted = 0;
  for (let segment = times.length - 2; segment >= 0; segment -= 1) {
    const seconds = travelTime(times, segment);
    if (seconds === null) continue;
    actualS += seconds;
    expectedS += expected.travelS[segment] ?? 0;
    counted += 1;
    if (counted === settings.paceSegments) break;
  }
  if (expectedS === 0) return 1;
  return Math.min(settings.maxPace, Math.max(settings.minPace, actualS / expectedS));
}

export interface BusState {
  distanceM: number;
  measuredAgoS: number;
  /** Known seconds until it moves, for example until the planned start at the first stop. */
  waitS: number;
  pace: number;
}

/**
 * Methods C and D: the rest of this piece of road, then each later piece and the time at each stop
 * between. The time on the road is scaled by the pace of this trip.
 */
export function predictFromTimes(
  stops: readonly PlannedStop[],
  expected: Expected,
  { distanceM, measuredAgoS, waitS, pace }: BusState,
  errors?: MeasuredErrors,
): Prediction[] {
  const predictions: Prediction[] = [];
  let elapsedS = 0;
  for (const [stopIndex, stop] of stops.entries()) {
    if (stop.distanceM < distanceM) continue;
    const previousM = stops[stopIndex - 1]?.distanceM;
    if (previousM !== undefined) {
      const lengthM = stop.distanceM - previousM;
      const leftM = Math.min(lengthM, stop.distanceM - distanceM);
      const share = lengthM > 0 ? leftM / lengthM : 0;
      const segmentS = share * (expected.travelS[stopIndex - 1] ?? 0);
      elapsedS += segmentS * pace;
    }
    // The bus has driven on since it was measured, unless it was still waiting.
    const etaS = Math.max(0, Math.max(0, waitS) + elapsedS - (waitS > 0 ? 0 : measuredAgoS));
    predictions.push({ stopIndex, ...withRange(etaS, errors) });
    elapsedS += expected.dwellS[stopIndex] ?? 0;
  }
  return predictions;
}
