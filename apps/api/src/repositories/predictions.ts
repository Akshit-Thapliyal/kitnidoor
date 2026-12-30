import type { RoadSpeeds } from '@kitnidoor/eta';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { borrowedSpeeds, routes, stopEvents, trips } from '../db/schema.ts';

/** Every version of the line that has been driven or can be driven, including this one. */
export async function listDrivenVersions(db: Database, orgId: string, routeId: string) {
  const [route] = await db
    .select({ lineId: routes.lineId })
    .from(routes)
    .where(and(eq(routes.orgId, orgId), eq(routes.id, routeId)));
  if (!route) return [];
  const rows = await db
    .select({ id: routes.id })
    .from(routes)
    .where(
      and(
        eq(routes.orgId, orgId),
        eq(routes.lineId, route.lineId),
        inArray(routes.status, ['published', 'retired']),
      ),
    );
  return rows.map(({ id }) => id);
}

/** Stop times of the newest finished trips, leaving out times that were guessed across a long gap. */
export async function listPastStopTimes(
  db: Database,
  orgId: string,
  routeIds: string[],
  limits: { trips: number; maxGapS: number },
) {
  const newest = db
    .select({ id: trips.id })
    .from(trips)
    .where(and(eq(trips.orgId, orgId), inArray(trips.routeId, routeIds), isNotNull(trips.endedAt)))
    .orderBy(desc(trips.startedAt))
    .limit(limits.trips);
  return db
    .select({
      tripId: stopEvents.tripId,
      seq: stopEvents.seq,
      kind: stopEvents.kind,
      at: stopEvents.at,
    })
    .from(stopEvents)
    .where(and(inArray(stopEvents.tripId, newest), lt(stopEvents.gapS, limits.maxGapS)))
    .orderBy(asc(stopEvents.tripId), asc(stopEvents.seq));
}

export async function findBorrowedSpeeds(db: Database, routeId: string) {
  const [row] = await db.select().from(borrowedSpeeds).where(eq(borrowedSpeeds.routeId, routeId));
  return row;
}

/** One published route whose road speeds are missing or old. */
export async function findRouteWithoutSpeeds(db: Database, before: Date) {
  const [route] = await db
    .select({ id: routes.id, orgId: routes.orgId })
    .from(routes)
    .leftJoin(borrowedSpeeds, eq(borrowedSpeeds.routeId, routes.id))
    .where(
      and(
        eq(routes.status, 'published'),
        or(isNull(borrowedSpeeds.fetchedAt), lt(borrowedSpeeds.fetchedAt, before)),
      ),
    )
    .limit(1);
  return route;
}

export async function saveBorrowedSpeeds(
  db: Database,
  row: { routeId: string; city: string | null; speeds: RoadSpeeds; fetchedAt: Date },
): Promise<void> {
  await db
    .insert(borrowedSpeeds)
    .values(row)
    .onConflictDoUpdate({
      target: borrowedSpeeds.routeId,
      set: { city: row.city, speeds: row.speeds, fetchedAt: row.fetchedAt },
    });
}
