import type {
  Coordinates,
  DepartureInput,
  EditorSummary,
  NewRouteInput,
  RouteDraft,
  RouteStatus,
  RouteSummary,
} from '@kitnidoor/shared';
import { and, asc, eq, inArray, isNull, ne, notExists, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '../db/client.ts';
import { readLine, readPoint } from '../db/geo.ts';
import { departures, routes, routeStops, stops, trips } from '../db/schema.ts';

const looks = {
  name: routes.name,
  code: routes.code,
  color: routes.color,
  lengthM: routes.lengthM,
};
const versionColumns = {
  id: routes.id,
  lineId: routes.lineId,
  status: routes.status,
  ...looks,
  path: readLine(routes.path),
};
const inOrder = [asc(routes.code), asc(routes.name), asc(routes.id)];

/** What riders see. Their `id` is the line, which stays the same when the route is edited. */
export function listPublishedRoutes(
  db: Database,
  orgId: string,
  onlyLines?: string[],
): Promise<(RouteSummary & { versionId: string; isLive: boolean })[]> {
  const version = alias(routes, 'version');
  const activeTrip = db
    .select({ one: sql`1` })
    .from(trips)
    .innerJoin(version, eq(version.id, trips.routeId))
    .where(and(eq(version.lineId, routes.lineId), isNull(trips.endedAt)));
  return db
    .select({
      id: routes.lineId,
      versionId: routes.id,
      isLive: sql<boolean>`EXISTS (${activeTrip})`,
      ...looks,
    })
    .from(routes)
    .where(
      and(
        eq(routes.orgId, orgId),
        eq(routes.status, 'published'),
        onlyLines && inArray(routes.lineId, onlyLines),
      ),
    )
    .orderBy(...inOrder);
}

export async function listEditorRoutes(db: Database, orgId: string): Promise<EditorSummary[]> {
  const rows = await db
    .select({ id: routes.id, lineId: routes.lineId, status: routes.status, ...looks })
    .from(routes)
    .where(and(eq(routes.orgId, orgId), ne(routes.status, 'retired')))
    .orderBy(...inOrder);
  return rows.flatMap(({ status, ...row }) => (status === 'retired' ? [] : [{ ...row, status }]));
}

async function findOne(db: Database, orgId: string, condition: SQL | undefined) {
  const [route] = await db
    .select(versionColumns)
    .from(routes)
    .where(and(eq(routes.orgId, orgId), condition));
  // PostGIS gives null for an empty line, which the reader above cannot express in its type.
  return route && { ...route, path: (route.path as Coordinates[] | null) ?? [] };
}

export const findVersion = (db: Database, orgId: string, routeId: string) =>
  findOne(db, orgId, eq(routes.id, routeId));

export const findByStatus = (
  db: Database,
  orgId: string,
  lineId: string,
  status: 'draft' | 'published',
) => findOne(db, orgId, and(eq(routes.lineId, lineId), eq(routes.status, status)));

/** Makes edits of the same route wait for each other. */
export async function lockLine(db: Database, orgId: string, lineId: string): Promise<void> {
  await db
    .select({ id: routes.id })
    .from(routes)
    .where(and(eq(routes.orgId, orgId), eq(routes.lineId, lineId)))
    .orderBy(asc(routes.id))
    .for('update');
}

export function listRouteStops(db: Database, orgId: string, routeId: string) {
  return db
    .select({
      id: stops.id,
      name: stops.name,
      seq: routeStops.seq,
      distanceM: routeStops.distanceM,
      plannedOffsetS: routeStops.plannedOffsetS,
      location: readPoint(stops.location),
    })
    .from(routeStops)
    .innerJoin(stops, eq(stops.id, routeStops.stopId))
    .where(and(eq(stops.orgId, orgId), eq(routeStops.routeId, routeId)))
    .orderBy(asc(routeStops.seq));
}

export async function listDepartures(
  db: Database,
  orgId: string,
  routeId: string,
): Promise<DepartureInput[]> {
  const rows = await db
    .select({ weekdays: departures.weekdays, localTime: departures.localTime })
    .from(departures)
    .innerJoin(routes, eq(routes.id, departures.routeId))
    .where(and(eq(routes.orgId, orgId), eq(departures.routeId, routeId)))
    .orderBy(asc(departures.localTime), asc(departures.id));
  // PostgreSQL answers with seconds: 07:30:00.
  return rows.map((row) => ({ ...row, localTime: row.localTime.slice(0, 5) }));
}

export async function insertDraft(
  db: Database,
  orgId: string,
  input: NewRouteInput,
  lineId?: string,
): Promise<string> {
  const { name, code, color } = input;
  const [saved] = await db
    .insert(routes)
    .values({ orgId, name, code, color, ...(lineId && { lineId }) })
    .returning({ id: routes.id });
  if (!saved) throw new Error('The database did not return the new route');
  return saved.id;
}

export interface MeasuredDraft extends RouteDraft {
  lengthM: number;
  /** One for each stop, or null while the stops do not fit the line. */
  distancesM: number[] | null;
}

/** Replaces everything in a draft. Must run inside a transaction, after `lockLine`. */
export async function replaceDraft(
  db: Database,
  orgId: string,
  routeId: string,
  draft: MeasuredDraft,
): Promise<void> {
  const { name, code, color, path, lengthM } = draft;
  await db
    .update(routes)
    .set({ name, code, color, lengthM, path: path.length >= 2 ? path : null })
    .where(and(eq(routes.orgId, orgId), eq(routes.id, routeId)));

  // A stop that did not change keeps its id, so a link to it still works in the new version.
  const existing = await db
    .select({ id: stops.id, name: stops.name, location: readPoint(stops.location) })
    .from(stops)
    .innerJoin(routeStops, eq(routeStops.stopId, stops.id))
    .innerJoin(routes, eq(routes.id, routeStops.routeId))
    .where(
      and(
        eq(stops.orgId, orgId),
        eq(routes.lineId, sql`(SELECT line_id FROM ${routes} AS this WHERE this.id = ${routeId})`),
      ),
    )
    .orderBy(asc(routeStops.seq));
  const key = (stop: { name: string; location: Coordinates }) =>
    JSON.stringify([stop.name, stop.location]);
  const unused = new Map(existing.map((stop) => [stop.id, key(stop)]));
  // On a loop the same stop comes twice. Each visit is a stop of its own, with its own link.
  const reused = draft.stops.map((stop) => {
    const id = [...unused].find(([, existingKey]) => existingKey === key(stop))?.[0];
    if (id) unused.delete(id);
    return id;
  });
  const added = draft.stops.filter((_, index) => !reused[index]);
  const saved =
    added.length === 0
      ? []
      : await db
          .insert(stops)
          .values(added.map((stop) => ({ orgId, name: stop.name, location: stop.location })))
          .returning({ id: stops.id });
  const newIds = saved.map((stop) => stop.id);
  const stopIds = reused.map((id) => id ?? newIds.shift());

  await db.delete(routeStops).where(eq(routeStops.routeId, routeId));
  if (draft.stops.length > 0) {
    await db.insert(routeStops).values(
      draft.stops.map((stop, seq) => ({
        routeId,
        stopId: stopIds[seq] ?? '',
        seq,
        distanceM: draft.distancesM?.[seq] ?? null,
        plannedOffsetS: stop.plannedOffsetS,
      })),
    );
  }
  await db.delete(departures).where(eq(departures.routeId, routeId));
  if (draft.departures.length > 0) {
    await db.insert(departures).values(draft.departures.map((entry) => ({ ...entry, routeId })));
  }
  await deleteUnusedStops(db, orgId);
}

async function deleteUnusedStops(db: Database, orgId: string): Promise<void> {
  await db
    .delete(stops)
    .where(
      and(
        eq(stops.orgId, orgId),
        notExists(db.select().from(routeStops).where(eq(routeStops.stopId, stops.id))),
      ),
    );
}

export async function setRouteStatus(
  db: Database,
  orgId: string,
  routeId: string,
  status: RouteStatus,
): Promise<void> {
  await db
    .update(routes)
    .set({ status })
    .where(and(eq(routes.orgId, orgId), eq(routes.id, routeId)));
}

export async function deleteRoute(db: Database, orgId: string, routeId: string): Promise<void> {
  await db.delete(routes).where(and(eq(routes.orgId, orgId), eq(routes.id, routeId)));
  await deleteUnusedStops(db, orgId);
}

export async function countLines(db: Database, orgId: string): Promise<number> {
  const [row] = await db
    .select({ total: sql<number>`count(DISTINCT ${routes.lineId})::int` })
    .from(routes)
    .where(and(eq(routes.orgId, orgId), ne(routes.status, 'retired')));
  return row?.total ?? 0;
}

/** Which of these routes exist in this workspace and are in use. */
export async function filterLines(
  db: Database,
  orgId: string,
  lineIds: string[],
): Promise<string[]> {
  if (lineIds.length === 0) return [];
  const rows = await db
    .selectDistinct({ lineId: routes.lineId })
    .from(routes)
    .where(
      and(eq(routes.orgId, orgId), eq(routes.status, 'published'), inArray(routes.lineId, lineIds)),
    );
  return rows.map((row) => row.lineId);
}
