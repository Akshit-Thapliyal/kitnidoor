import type { Coordinates } from '@kitnidoor/shared';
import sample from '../db/sample-route.json' with { type: 'json' };
import type { Database } from '../db/client.ts';
import { createRoute, getVersion, publishDraft, saveDraft } from './routes.ts';

const DAILY = [1, 2, 3, 4, 5, 6, 7];

/** Adds an invented route, clearly named as a sample, so a new workspace has something to try. */
export async function addSampleRoute(db: Database, orgId: string): Promise<{ lineId: string }> {
  return db.transaction(async (tx) => {
    const { name, code, color } = sample;
    const { id } = await createRoute(tx, orgId, { name, code, color });
    await saveDraft(tx, orgId, id, {
      name,
      code,
      color,
      path: sample.path as Coordinates[],
      // About 8 minutes between stops, which is an invented but believable timetable.
      stops: sample.stops.map((stop, index) => ({
        name: stop.name,
        location: stop.location as Coordinates,
        plannedOffsetS: index * 8 * 60,
      })),
      departures: ['07:30', '12:00', '17:15'].map((localTime) => ({ weekdays: DAILY, localTime })),
    });
    await publishDraft(tx, orgId, id);
    return { lineId: (await getVersion(tx, orgId, id)).lineId };
  });
}
