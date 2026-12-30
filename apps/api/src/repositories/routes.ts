import type { Coordinates, RouteSummary, Stop } from '@kitnidoor/shared';
import { and, asc, count, eq, sql } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { readLine, readPoint } from '../db/geo.ts';
import { routes, routeStops, stops } from '../db/schema.ts';

const summaryColumns = {
  id: routes.id,
  name: routes.name,
  code: routes.code,
  color: routes.color,
  lengthM: routes.lengthM,
};

export function listRoutes(db: Database, orgId: string): Promise<RouteSummary[]> {
  return db
    .select(summaryColumns)
    .from(routes)
    .where(eq(routes.orgId, orgId))
    .orderBy(asc(routes.code), asc(routes.name));
}

export async function countRoutes(db: Database, orgId: string): Promise<number> {
  const [row] = await db.select({ total: count() }).from(routes).where(eq(routes.orgId, orgId));
  return row?.total ?? 0;
}

export async function findRoute(db: Database, orgId: string, routeId: string) {
  const [route] = await db
    .select({ ...summaryColumns, path: readLine(routes.path) })
    .from(routes)
    .where(and(eq(routes.orgId, orgId), eq(routes.id, routeId)));
  return route;
}

export function listRouteStops(db: Database, orgId: string, routeId: string): Promise<Stop[]> {
  return db
    .select({
      id: stops.id,
      name: stops.name,
      seq: routeStops.seq,
      distanceM: routeStops.distanceM,
      location: readPoint(stops.location),
    })
    .from(routeStops)
    .innerJoin(stops, eq(stops.id, routeStops.stopId))
    .where(and(eq(stops.orgId, orgId), eq(routeStops.routeId, routeId)))
    .orderBy(asc(routeStops.seq));
}

export interface NewRoute {
  name: string;
  code: string;
  color: string;
  path: Coordinates[];
  stops: { name: string; location: Coordinates }[];
}

/** Saves a route with its stops, or nothing at all if any part fails. */
export function insertRoute(db: Database, orgId: string, input: NewRoute): Promise<string> {
  return db.transaction(async (tx) => {
    const { stops: newStops, ...route } = input;
    const [saved] = await tx
      .insert(routes)
      .values({ ...route, orgId, lengthM: 0 })
      .returning({ id: routes.id });
    if (!saved) throw new Error('The database did not return the new route');
    const routeId = saved.id;

    // ::geography makes PostGIS measure in metres on the globe instead of in degrees.
    await tx
      .update(routes)
      .set({ lengthM: sql`ST_Length(${routes.path}::geography)` })
      .where(eq(routes.id, routeId));

    const savedStops = await tx
      .insert(stops)
      .values(newStops.map((stop) => ({ ...stop, orgId })))
      .returning({ id: stops.id });
    await tx.insert(routeStops).values(
      savedStops.map((stop, seq) => ({
        routeId,
        stopId: stop.id,
        seq,
        distanceM: sql`(
          SELECT ST_LineLocatePoint(r.path, s.location) * r.length_m
          FROM routes r, stops s WHERE r.id = ${routeId} AND s.id = ${stop.id}
        )`,
      })),
    );
    return routeId;
  });
}
