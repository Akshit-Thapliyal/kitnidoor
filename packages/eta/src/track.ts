import {
  distanceBetweenM,
  placesOnLine,
  type Line,
  type PlaceOnLine,
  type Position,
} from './line.ts';

/** Faster than any bus here, so a point that needs more is a GPS mistake. */
const MAX_SPEED_MPS = 150 / 3.6;
/** Points less exact than this are not used. */
const MAX_FIX_ACCURACY_M = 100;
/** Further from the line than this, the bus is not on its route. */
export const MAX_ROUTE_OFFSET_M = 100;
/** GPS moves around while a bus stands still, so a small step back is not a real one. */
const BACKWARD_SLACK_M = 50;
/** A bus counts as at a stop from this far before it until this far after it. */
export const STOP_RADIUS_M = 25;
/** After this many points that fit the line but not the trip, the old place was wrong. */
const MISSES_BEFORE_RESTART = 5;

export interface Fix {
  location: Position;
  accuracyM: number;
  atMs: number;
}

export type Rejection = 'low_accuracy' | 'too_old' | 'jump';

/** Everything needed to continue a trip. Plain data, so it can be stored and read back. */
export interface TripProgress {
  lastFix: Fix | null;
  /** The last point that was thrown out as a jump. If the next one agrees with it, it was right. */
  suspect: Fix | null;
  /** The furthest place reached along the route, or null before the bus has been on it. */
  distanceM: number | null;
  /** When the bus was first measured at that place's fix. */
  distanceAtMs: number | null;
  offRouteSinceMs: number | null;
  misses: number;
  /** The first of these points. It shows which way the bus drives. Missing in older trips. */
  firstMiss?: Fix | null;
  /** Where and when the bus last got clearly further. Missing in trips from before this existed. */
  still?: { distanceM: number; sinceMs: number } | null;
}

/** Less progress than this is standing still. GPS alone moves a parked bus by some metres. */
const STILL_M = 50;

export interface StopEvent {
  stopIndex: number;
  kind: 'arrived' | 'departed';
  atMs: number;
  /** The time between the two points that this moment was worked out from. */
  gapMs: number;
}

export interface Advance {
  progress: TripProgress;
  events: StopEvent[];
  rejected: Rejection | null;
}

export const newTrip = (): TripProgress => ({
  lastFix: null,
  suspect: null,
  distanceM: null,
  distanceAtMs: null,
  offRouteSinceMs: null,
  misses: 0,
  firstMiss: null,
  still: null,
});

function isReachable(from: Fix, to: Fix): boolean {
  const seconds = (to.atMs - from.atMs) / 1000;
  const slackM = from.accuracyM + to.accuracyM;
  return distanceBetweenM(from.location, to.location) <= MAX_SPEED_MPS * seconds + slackM;
}

/** Of the passes near the bus, the one that fits how far the trip has come. */
function choosePlace(
  places: readonly PlaceOnLine[],
  progress: TripProgress,
  atMs: number,
): PlaceOnLine | null {
  const { distanceM, distanceAtMs } = progress;
  if (distanceM === null || distanceAtMs === null) {
    // A trip starts near the beginning. On a loop the end is the same place, so prefer the start.
    const nearestM = Math.min(...places.map((place) => place.offsetM));
    return places.find((place) => place.offsetM <= nearestM + STOP_RADIUS_M) ?? null;
  }
  const furthestM = distanceM + STOP_RADIUS_M + (MAX_SPEED_MPS * (atMs - distanceAtMs)) / 1000;
  let best: PlaceOnLine | null = null;
  let bestCost = Infinity;
  for (const place of places) {
    if (place.distanceM < distanceM - BACKWARD_SLACK_M || place.distanceM > furthestM) continue;
    // Being close to the line matters most. A long way ahead is less likely than a short one.
    const cost = place.offsetM + Math.abs(place.distanceM - distanceM) * 0.05;
    if (cost < bestCost) {
      best = place;
      bestCost = cost;
    }
  }
  return best;
}

/**
 * Where to start again. A road that is driven out and back has two places here, and the way the
 * bus came since `earlier` tells them apart: only one of them is that much further along.
 */
function chooseNewPlace(
  line: Line,
  places: readonly PlaceOnLine[],
  earlier: Fix | null,
  fix: Fix,
): PlaceOnLine | null {
  const before = earlier ? placesOnLine(line, earlier.location, MAX_ROUTE_OFFSET_M) : [];
  const movedM = earlier ? distanceBetweenM(earlier.location, fix.location) : 0;
  if (before.length > 0 && movedM > 2 * STOP_RADIUS_M) {
    let best: PlaceOnLine | null = null;
    let bestCost = Infinity;
    for (const place of places) {
      for (const { distanceM } of before) {
        const cost = Math.abs(place.distanceM - distanceM - movedM) + place.offsetM;
        if (place.distanceM > distanceM && cost < bestCost) {
          best = place;
          bestCost = cost;
        }
      }
    }
    if (best) return best;
  }
  return choosePlace(places, newTrip(), fix.atMs);
}

/** Arrivals and departures between two places, with the times spread evenly over the distance. */
function stopEvents(
  stopsM: readonly number[],
  from: { distanceM: number; atMs: number } | null,
  to: { distanceM: number; atMs: number },
): StopEvent[] {
  const events: StopEvent[] = [];
  const gapMs = from ? to.atMs - from.atMs : 0;
  const add = (stopIndex: number, kind: StopEvent['kind'], edgeM: number) => {
    if (to.distanceM < edgeM) return;
    if (from) {
      if (from.distanceM >= edgeM) return;
      const share = (edgeM - from.distanceM) / (to.distanceM - from.distanceM);
      events.push({ stopIndex, kind, atMs: Math.round(from.atMs + share * gapMs), gapMs });
    } else if (kind === 'arrived' && to.distanceM <= edgeM + 2 * STOP_RADIUS_M) {
      // The trip starts at this stop. Stops before it were never visited, so they get no event.
      events.push({ stopIndex, kind, atMs: to.atMs, gapMs });
    }
  };
  for (const [index, stopM] of stopsM.entries()) {
    add(index, 'arrived', stopM - STOP_RADIUS_M);
    add(index, 'departed', stopM + STOP_RADIUS_M);
  }
  return events;
}

/**
 * Takes a trip one GPS point further. The bus only ever moves forward along the route, which is
 * what tells the two directions of a shared road, or the two ends of a loop, apart.
 */
export function advanceTrip(
  line: Line,
  stopsM: readonly number[],
  progress: TripProgress,
  fix: Fix,
): Advance {
  const reject = (rejected: Rejection, change: Partial<TripProgress> = {}): Advance => ({
    progress: { ...progress, ...change },
    events: [],
    rejected,
  });
  if (fix.accuracyM > MAX_FIX_ACCURACY_M) return reject('low_accuracy');
  const { lastFix, suspect } = progress;
  if (lastFix) {
    if (fix.atMs <= lastFix.atMs) return reject('too_old');
    const agreesWithSuspect = suspect && fix.atMs > suspect.atMs && isReachable(suspect, fix);
    if (!isReachable(lastFix, fix) && !agreesWithSuspect) return reject('jump', { suspect: fix });
  }

  const next: TripProgress = { ...progress, lastFix: fix, suspect: null };
  const places = placesOnLine(line, fix.location, MAX_ROUTE_OFFSET_M);
  if (places.length === 0) {
    next.offRouteSinceMs ??= fix.atMs;
    return { progress: next, events: [], rejected: null };
  }
  next.offRouteSinceMs = null;

  const place = choosePlace(places, progress, fix.atMs);
  if (!place) {
    next.misses += 1;
    if (next.misses === 1) next.firstMiss = fix;
    if (next.misses < MISSES_BEFORE_RESTART) return { progress: next, events: [], rejected: null };
    const restarted = chooseNewPlace(line, places, next.firstMiss ?? null, fix);
    next.distanceM = restarted?.distanceM ?? null;
    next.distanceAtMs = fix.atMs;
    next.misses = 0;
    next.firstMiss = null;
    next.still = null;
    return { progress: next, events: [], rejected: null };
  }
  next.misses = 0;
  next.firstMiss = null;
  next.distanceM = Math.max(progress.distanceM ?? 0, place.distanceM);
  next.distanceAtMs = fix.atMs;
  if (!progress.still || next.distanceM >= progress.still.distanceM + STILL_M) {
    next.still = { distanceM: next.distanceM, sinceMs: fix.atMs };
  }
  const from =
    progress.distanceM !== null && progress.distanceAtMs !== null
      ? { distanceM: progress.distanceM, atMs: progress.distanceAtMs }
      : null;
  const events = stopEvents(stopsM, from, { distanceM: next.distanceM, atMs: fix.atMs });
  return { progress: next, events, rejected: null };
}
