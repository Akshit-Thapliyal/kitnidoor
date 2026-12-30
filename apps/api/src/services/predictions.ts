import {
  ERRORS,
  expectTimes,
  learnHistory,
  localClock,
  paceOf,
  predictFromTimes,
  RELIABLE_TRIPS,
  STOP_RADIUS_M,
  timeBucket,
  type History,
  type PastTrip,
  type PlannedStop,
  type Prediction,
  type RoadSpeeds,
  type StopTimes,
  type TripProgress,
} from '@kitnidoor/eta';
import type { PredictionBasis } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import {
  findBorrowedSpeeds,
  listDrivenVersions,
  listPastStopTimes,
} from '../repositories/predictions.ts';
import { measureRoute, type MeasuredRoute } from './trips.ts';

/** Older trips say little about today's traffic. */
const MAX_TRIPS = 200;
/** A stop time between two points further apart than this is a guess. */
export const MAX_GAP_S = 90;
const KEEP_MODEL_MS = 10 * 60 * 1000;
const MAX_MODELS = 200;

interface Model {
  lineId: string;
  history: History;
  roads: RoadSpeeds | null;
  madeAtMs: number;
}

/** What has been learned about each route. Made from the database, so it can always be made again. */
const models = new Map<string, Promise<Model>>();

/** Call after a trip of this line has ended. */
export function forgetModels(lineId: string): void {
  for (const [routeId, model] of models) {
    void model.then(
      (known) => known.lineId === lineId && models.delete(routeId),
      () => models.delete(routeId),
    );
  }
}

type Event = Awaited<ReturnType<typeof listPastStopTimes>>[number];

export function toStopTimes(events: Pick<Event, 'seq' | 'kind' | 'at'>[], count: number) {
  const times: StopTimes[] = Array.from({ length: count }, () => ({
    arrivedMs: null,
    departedMs: null,
  }));
  for (const { seq, kind, at } of events) {
    const stop = times[seq];
    if (stop) stop[kind === 'arrived' ? 'arrivedMs' : 'departedMs'] = at.getTime();
  }
  return times;
}

/** A new version often changes only the timetable. Then what was learned before is still right. */
const shapeOf = ({ line, stops }: MeasuredRoute) =>
  JSON.stringify([line.points, stops.map((stop) => Math.round(stop.distanceM))]);

async function makeModel(
  db: Database,
  org: { id: string; timeZone: string },
  routeId: string,
  now: Date,
): Promise<Model> {
  const route = await measureRoute(db, org.id, routeId);
  const versions = await listDrivenVersions(db, org.id, routeId);
  const shapes = await Promise.all(versions.map((id) => measureRoute(db, org.id, id)));
  const sameRoad = versions.filter((_, index) => {
    const other = shapes[index];
    return other && shapeOf(other) === shapeOf(route);
  });
  const [events, borrowed] = await Promise.all([
    sameRoad.length > 0
      ? listPastStopTimes(db, org.id, sameRoad, { trips: MAX_TRIPS, maxGapS: MAX_GAP_S })
      : [],
    findBorrowedSpeeds(db, routeId),
  ]);
  const past = [...Map.groupBy(events, ({ tripId }) => tripId).values()].flatMap(
    (tripEvents): PastTrip[] => {
      const [first] = tripEvents;
      return first
        ? [
            {
              bucket: timeBucket(first.at, org.timeZone),
              times: toStopTimes(tripEvents, route.stops.length),
            },
          ]
        : [];
    },
  );
  return {
    lineId: route.lineId,
    history: learnHistory(past, route.stops.length),
    roads: borrowed?.speeds ?? null,
    madeAtMs: now.getTime(),
  };
}

async function getModel(
  db: Database,
  org: { id: string; timeZone: string },
  routeId: string,
  now: Date,
): Promise<Model> {
  const known = models.get(routeId);
  if (known && now.getTime() - (await known).madeAtMs < KEEP_MODEL_MS) return known;
  // Kept as a promise, so that a hundred riders who open the page together cause one calculation.
  const model = makeModel(db, org, routeId, now);
  model.catch(() => models.delete(routeId));
  const [oldest] = models.keys();
  if (models.size >= MAX_MODELS && oldest) models.delete(oldest);
  models.set(routeId, model);
  return model;
}

interface RunningTrip {
  progress: Pick<TripProgress, 'distanceM' | 'distanceAtMs'>;
  plannedStartAt: Date | null;
  times: StopTimes[];
}

export async function predict(
  db: Database,
  org: { id: string; timeZone: string },
  trip: RunningTrip & { routeId: string },
  now: Date,
): Promise<{ predictions: Prediction[]; basis: PredictionBasis }> {
  const { stops } = await measureRoute(db, org.id, trip.routeId);
  const { history, roads } = await getModel(db, org, trip.routeId, now);
  return predictTrip({ ...trip, stops, history, roads, timeZone: org.timeZone, now });
}

/** Turns what is known about a route and one bus into arrival times. Also used by the demo. */
export function predictTrip({
  stops,
  history,
  roads,
  timeZone,
  now,
  progress: { distanceM, distanceAtMs },
  plannedStartAt,
  times,
}: RunningTrip & {
  stops: readonly PlannedStop[];
  history: History;
  roads: RoadSpeeds | null;
  timeZone: string;
  now: Date;
}): { predictions: Prediction[]; basis: PredictionBasis } {
  const expected = expectTimes({
    stops,
    history,
    roads,
    bucket: timeBucket(now, timeZone),
    hour: localClock(now, timeZone).hour,
  });
  const { tripCount } = history;
  const isLearned = tripCount >= RELIABLE_TRIPS;
  const basis: PredictionBasis = {
    method: isLearned ? 'history' : expected.basis,
    tripCount,
  };
  if (distanceM === null || distanceAtMs === null) return { predictions: [], basis };

  const firstM = stops[0]?.distanceM ?? 0;
  const isAtStart = distanceM <= firstM + STOP_RADIUS_M;
  const waitS = isAtStart && plannedStartAt ? (plannedStartAt.getTime() - now.getTime()) / 1000 : 0;
  const isWaiting = waitS > 0;
  return {
    basis,
    predictions: predictFromTimes(
      stops,
      expected,
      {
        // A bus that waits at the first stop has not left it yet, so riders there still see it.
        distanceM: isWaiting ? firstM : distanceM,
        measuredAgoS: Math.max(0, (now.getTime() - distanceAtMs) / 1000),
        waitS,
        pace: paceOf(expected, times),
      },
      isLearned ? ERRORS.learned : ERRORS.newRoute,
    ),
  };
}
