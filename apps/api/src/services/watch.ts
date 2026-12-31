import { judgeIncidents, type IncidentKind } from '@kitnidoor/eta';
import type { Database } from '../db/client.ts';
import {
  closeIncidents,
  closeIncidentsOfEndedTrips,
  listIncidents,
  listRunningTrips,
  openIncidents,
  type RunningTrip,
} from '../repositories/incidents.ts';
import { sendAlerts } from './alerts.ts';
import type { LiveHub } from './hub.ts';
import { getLiveLine } from './live.ts';
import type { PushSender } from './push.ts';
import { measureRoute, type MeasuredRoute } from './trips.ts';

const EVERY_MS = 15_000;
/** Without a running trip there is little to do, and the free database can sleep. */
const IDLE_CHECKS = 4;

/** Seconds behind the timetable at the next stop. */
function lateBy(
  { plannedStartAt }: RunningTrip,
  { stops }: MeasuredRoute,
  next: { stopId: string; etaS: number } | undefined,
  now: Date,
): number | null {
  const planned = stops.find(({ id }) => id === next?.stopId)?.plannedOffsetS;
  const start = stops[0]?.plannedOffsetS;
  if (!plannedStartAt || !next || planned == null || start == null) return null;
  const plannedMs = plannedStartAt.getTime() + (planned - start) * 1000;
  return (now.getTime() + next.etaS * 1000 - plannedMs) / 1000;
}

/** Looks at every running trip once. Returns how many there are. */
export async function checkTrips(
  db: Database,
  hub: LiveHub,
  push: PushSender,
  now: Date,
  onError: (error: unknown) => void,
): Promise<number> {
  await closeIncidentsOfEndedTrips(db);
  const running = await listRunningTrips(db);
  const known = await listIncidents(
    db,
    running.map(({ id }) => id),
    true,
  );
  // Trips of the same line share one prediction.
  const lines = Map.groupBy(running, ({ org, lineId }) => `${org.id}/${lineId}`);
  for (const trips of lines.values()) {
    const [{ org, lineId } = {}] = trips;
    if (!org || !lineId) continue;
    try {
      const live = await getLiveLine(db, org, lineId, now);
      for (const trip of trips) {
        const route = await measureRoute(db, org.id, trip.routeId);
        const arrivals = live.trips.find(({ id }) => id === trip.id)?.arrivals ?? [];
        const open = new Set<IncidentKind>(
          known.filter(({ tripId }) => tripId === trip.id).map(({ kind }) => kind),
        );
        const heardAtMs = trip.progress.lastFix?.atMs ?? trip.startedAt.getTime();
        const { opened, closed } = judgeIncidents(open, {
          silentS: (now.getTime() - heardAtMs) / 1000,
          progress: trip.progress,
          firstStopM: route.stops[0]?.distanceM ?? 0,
          lastStopM: route.stops.at(-1)?.distanceM ?? 0,
          lateS: lateBy(trip, route, arrivals[0], now),
        });
        await openIncidents(db, trip.id, opened, now);
        await closeIncidents(db, trip.id, closed, now);
        if (opened.length + closed.length > 0) hub.publish(org.id, lineId);
        for (const kind of opened) open.add(kind);
        for (const kind of closed) open.delete(kind);
        const reachedM = trip.progress.distanceM ?? 0;
        const ahead = new Set(
          route.stops.filter(({ distanceM }) => distanceM > reachedM).map(({ id }) => id),
        );
        await sendAlerts(db, push, trip, { arrivals, ahead }, open, now, onError);
      }
    } catch (error) {
      // One broken route or push service must not stop the checks of all other buses.
      onError(error);
    }
  }
  return running.length;
}

/** Checks all running trips every 15 seconds. Returns a function that stops it. */
export function watchTrips(
  db: Database,
  hub: LiveHub,
  push: PushSender,
  onError: (error: unknown) => void,
) {
  let isRunning = false;
  let skip = 0;
  const timer = setInterval(() => {
    if (isRunning) return;
    if (skip > 0) {
      skip -= 1;
      return;
    }
    isRunning = true;
    checkTrips(db, hub, push, new Date(), onError)
      .then((count) => {
        if (count === 0) skip = IDLE_CHECKS - 1;
      })
      .catch(onError)
      .finally(() => {
        isRunning = false;
      });
  }, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
