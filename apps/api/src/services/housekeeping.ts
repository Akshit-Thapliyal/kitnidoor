import { ALERT_DAYS, SILENT_TRIP_MS } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { deleteAlertsBefore } from '../repositories/alerts.ts';
import { deleteOldLocations, endSilentTrips } from '../repositories/trips.ts';
import type { LiveHub } from './hub.ts';
import { forgetModels } from './predictions.ts';
import { borrowForNextRoute, openRoadSource } from './road-speeds.ts';

const EVERY_MS = 60_000;
const RETRY_ROADS_MS = 10 * 60 * 1000;
const KEEP_LOCATIONS_MS = 14 * 24 * 60 * 60 * 1000;

/** Ends forgotten trips, and deletes old locations and alerts. */
export async function tidyUp(db: Database, hub: LiveHub, now: Date): Promise<void> {
  const ended = await endSilentTrips(db, new Date(now.getTime() - SILENT_TRIP_MS), now);
  for (const { orgId, lineId } of ended) {
    forgetModels(lineId);
    hub.publish(orgId, lineId);
  }
  await deleteOldLocations(db, new Date(now.getTime() - KEEP_LOCATIONS_MS));
  await deleteAlertsBefore(db, new Date(now.getTime() - ALERT_DAYS * 86_400_000));
}

/** Runs every minute while the server is awake. Returns a function that stops it. */
export function keepTidy(db: Database, hub: LiveHub, onError: (error: unknown) => void) {
  const roads = openRoadSource();
  let isRunning = false;
  let nextBorrowAt = 0;
  /** One route at a time, and a pause after a failure, to be a light user of a free service. */
  const borrow = async () => {
    if (Date.now() < nextBorrowAt) return;
    nextBorrowAt = Date.now() + RETRY_ROADS_MS;
    if (await borrowForNextRoute(db, roads, new Date())) nextBorrowAt = 0;
  };
  const timer = setInterval(() => {
    if (isRunning) return;
    isRunning = true;
    tidyUp(db, hub, new Date())
      .catch(onError)
      .then(borrow)
      .catch(onError)
      .finally(() => {
        isRunning = false;
      });
  }, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
