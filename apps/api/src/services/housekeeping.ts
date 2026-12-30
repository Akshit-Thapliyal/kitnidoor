import { SILENT_TRIP_MS } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { deleteOldLocations, endSilentTrips } from '../repositories/trips.ts';
import type { LiveHub } from './hub.ts';

const EVERY_MS = 60_000;
const KEEP_LOCATIONS_MS = 14 * 24 * 60 * 60 * 1000;

/** Ends forgotten trips and deletes old locations. */
export async function tidyUp(db: Database, hub: LiveHub, now: Date): Promise<void> {
  const ended = await endSilentTrips(db, new Date(now.getTime() - SILENT_TRIP_MS), now);
  for (const { orgId, lineId } of ended) hub.publish(orgId, lineId);
  await deleteOldLocations(db, new Date(now.getTime() - KEEP_LOCATIONS_MS));
}

/** Runs every minute while the server is awake. Returns a function that stops it. */
export function keepTidy(db: Database, hub: LiveHub, onError: (error: unknown) => void) {
  let isRunning = false;
  const timer = setInterval(() => {
    if (isRunning) return;
    isRunning = true;
    tidyUp(db, hub, new Date())
      .catch(onError)
      .finally(() => {
        isRunning = false;
      });
  }, EVERY_MS);
  timer.unref();
  return () => clearInterval(timer);
}
