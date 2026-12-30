import type { IncidentKind } from '@kitnidoor/eta';
import type { Incident } from '@kitnidoor/shared';
import { and, asc, eq, inArray, isNotNull, isNull, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { incidents, organizations, routes, trips } from '../db/schema.ts';

/** Every trip that is running now, in all workspaces. Only for the server's own checks. */
export function listRunningTrips(db: Database) {
  return db
    .select({
      id: trips.id,
      routeId: trips.routeId,
      lineId: routes.lineId,
      routeCode: routes.code,
      startedAt: trips.startedAt,
      plannedStartAt: trips.plannedStartAt,
      progress: trips.progress,
      org: {
        id: organizations.id,
        slug: organizations.slug,
        timeZone: organizations.timezone,
        visibility: organizations.visibility,
      },
    })
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(organizations, eq(organizations.id, trips.orgId))
    .where(isNull(trips.endedAt))
    .orderBy(asc(trips.id));
}
export type RunningTrip = Awaited<ReturnType<typeof listRunningTrips>>[number];

export async function listIncidents(db: Database, tripIds: string[], onlyOpen = false) {
  if (tripIds.length === 0) return [];
  return db
    .select()
    .from(incidents)
    .where(
      and(inArray(incidents.tripId, tripIds), onlyOpen ? isNull(incidents.closedAt) : undefined),
    )
    .orderBy(asc(incidents.openedAt), asc(incidents.kind));
}

export const describeIncident = (row: typeof incidents.$inferSelect): Incident => ({
  kind: row.kind,
  openedAt: row.openedAt.toISOString(),
  closedAt: row.closedAt?.toISOString() ?? null,
});

export async function openIncidents(db: Database, tripId: string, kinds: IncidentKind[], at: Date) {
  if (kinds.length === 0) return;
  await db
    .insert(incidents)
    .values(kinds.map((kind) => ({ tripId, kind, openedAt: at })))
    .onConflictDoNothing();
}

export async function closeIncidents(
  db: Database,
  tripId: string,
  kinds: IncidentKind[],
  at: Date,
) {
  if (kinds.length === 0) return;
  await db
    .update(incidents)
    .set({ closedAt: at })
    .where(
      and(eq(incidents.tripId, tripId), inArray(incidents.kind, kinds), isNull(incidents.closedAt)),
    );
}

/** A trip that is over has no open problems. */
export async function closeIncidentsOfEndedTrips(db: Database): Promise<void> {
  await db
    .update(incidents)
    .set({ closedAt: sql`${trips.endedAt}` })
    .from(trips)
    .where(
      and(eq(trips.id, incidents.tripId), isNotNull(trips.endedAt), isNull(incidents.closedAt)),
    );
}
