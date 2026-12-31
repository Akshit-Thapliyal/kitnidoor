import type { StopEvent, TripProgress } from '@kitnidoor/eta';
import type { Coordinates, EndReason, Trip } from '@kitnidoor/shared';
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import type { Database } from '../db/client.ts';
import { readPoint } from '../db/geo.ts';
import { positionPings, routes, stopEvents, trips, users, vehicles } from '../db/schema.ts';

const columns = {
  id: trips.id,
  routeId: trips.routeId,
  lineId: routes.lineId,
  routeName: routes.name,
  routeCode: routes.code,
  routeColor: routes.color,
  vehicle: vehicles.label,
  driver: users.name,
  plannedStartAt: trips.plannedStartAt,
  startedAt: trips.startedAt,
  endedAt: trips.endedAt,
  endReason: trips.endReason,
  progress: trips.progress,
};

function select(db: Database, orgId: string, ...conditions: (SQL | undefined)[]) {
  return db
    .select(columns)
    .from(trips)
    .innerJoin(routes, eq(routes.id, trips.routeId))
    .innerJoin(vehicles, eq(vehicles.id, trips.vehicleId))
    .innerJoin(users, eq(users.id, trips.driverId))
    .where(and(eq(trips.orgId, orgId), ...conditions));
}
export type TripRow = Awaited<ReturnType<typeof select>>[number];

const isActive = isNull(trips.endedAt);

export const describeTrip = ({ progress, routeId, ...trip }: TripRow): Trip => ({
  ...trip,
  plannedStartAt: trip.plannedStartAt?.toISOString() ?? null,
  startedAt: trip.startedAt.toISOString(),
  lastPointAt: progress.lastFix ? new Date(progress.lastFix.atMs).toISOString() : null,
  endedAt: trip.endedAt?.toISOString() ?? null,
});

export async function findTrip(db: Database, orgId: string, tripId: string) {
  const [trip] = await select(db, orgId, eq(trips.id, tripId));
  return trip;
}

export async function findActiveTripOf(db: Database, orgId: string, driverId: string) {
  const [trip] = await select(db, orgId, isActive, eq(trips.driverId, driverId));
  return trip;
}

export const listActiveTrips = (db: Database, orgId: string, lineId?: string) =>
  select(db, orgId, isActive, lineId ? eq(routes.lineId, lineId) : undefined).orderBy(
    asc(trips.startedAt),
    asc(trips.id),
  );

export const listTrips = (db: Database, orgId: string, page: { limit: number; offset: number }) =>
  select(db, orgId)
    .orderBy(desc(trips.startedAt), desc(trips.id))
    .limit(page.limit)
    .offset(page.offset);

/** Which of the vehicle and the driver is on another trip now. */
export async function findConflict(
  db: Database,
  orgId: string,
  vehicleId: string,
  driverId: string,
): Promise<'vehicle' | 'driver' | null> {
  const rows = await db
    .select({ vehicleId: trips.vehicleId, driverId: trips.driverId })
    .from(trips)
    .where(
      and(
        eq(trips.orgId, orgId),
        isActive,
        or(eq(trips.vehicleId, vehicleId), eq(trips.driverId, driverId)),
      ),
    );
  if (rows.some((row) => row.driverId === driverId)) return 'driver';
  return rows.length > 0 ? 'vehicle' : null;
}

export async function insertTrip(db: Database, trip: typeof trips.$inferInsert): Promise<string> {
  const [saved] = await db.insert(trips).values(trip).returning({ id: trips.id });
  if (!saved) throw new Error('The database did not return the new trip');
  return saved.id;
}

/** Reads a trip and makes other batches for it wait. */
export async function lockTrip(db: Database, orgId: string, tripId: string) {
  const [trip] = await db
    .select()
    .from(trips)
    .where(and(eq(trips.orgId, orgId), eq(trips.id, tripId)))
    .for('update');
  return trip;
}

export async function updateTrip(
  db: Database,
  tripId: string,
  change: Partial<typeof trips.$inferInsert>,
): Promise<void> {
  await db.update(trips).set(change).where(eq(trips.id, tripId));
}

export const endTripRow = (db: Database, tripId: string, endReason: EndReason, endedAt: Date) =>
  updateTrip(db, tripId, { endReason, endedAt });

/** Ends every trip that has been silent since before this moment. */
export async function endSilentTrips(db: Database, before: Date, now: Date, orgId?: string) {
  const ended = db
    .update(trips)
    .set({ endReason: 'silent', endedAt: now })
    .where(and(isActive, lt(trips.lastHeardAt, before), orgId ? eq(trips.orgId, orgId) : undefined))
    .returning({ orgId: trips.orgId, routeId: trips.routeId });
  const rows = await ended;
  if (rows.length === 0) return [];
  const lines = await db
    .select({ orgId: routes.orgId, lineId: routes.lineId })
    .from(routes)
    .where(
      inArray(
        routes.id,
        rows.map((row) => row.routeId),
      ),
    );
  return lines;
}

/** Forgets where buses were. Which stop was reached when is kept, because it is not a location. */
export async function deleteOldLocations(db: Database, before: Date): Promise<void> {
  await db.delete(positionPings).where(lt(positionPings.recordedAt, before));
  await db
    .update(trips)
    .set({
      progress: sql`${trips.progress} || '{"lastFix": null, "suspect": null}'::jsonb`,
    })
    .where(
      and(
        isNotNull(trips.endedAt),
        lt(trips.endedAt, before),
        sql`${trips.progress} -> 'lastFix' <> 'null'::jsonb`,
      ),
    );
}

export interface PingRow {
  id: string;
  location: Coordinates;
  accuracyM: number;
  recordedAt: Date;
  distanceM: number | null;
  rejectedReason: 'low_accuracy' | 'too_old' | 'jump' | null;
}

/**
 * Points of this trip that are stored already. A phone cannot be in two places at one moment, so
 * the same moment is the same point, also if Android and the app both sent it.
 */
export async function listKnownPings(
  db: Database,
  tripId: string,
  points: { id: string; recordedAt: Date }[],
) {
  return db
    .select({ id: positionPings.id, recordedAt: positionPings.recordedAt })
    .from(positionPings)
    .where(
      and(
        eq(positionPings.tripId, tripId),
        or(
          inArray(
            positionPings.id,
            points.map((point) => point.id),
          ),
          inArray(
            positionPings.recordedAt,
            points.map((point) => point.recordedAt),
          ),
        ),
      ),
    );
}

/** Every stored point of a trip, to work its way out again from the start. */
export const listPings = (db: Database, tripId: string): Promise<PingRow[]> =>
  db
    .select({
      id: positionPings.id,
      location: readPoint(positionPings.location),
      accuracyM: positionPings.accuracyM,
      recordedAt: positionPings.recordedAt,
      distanceM: positionPings.distanceM,
      rejectedReason: positionPings.rejectedReason,
    })
    .from(positionPings)
    .where(eq(positionPings.tripId, tripId))
    .orderBy(asc(positionPings.recordedAt));

/** Forgets what was worked out from a trip's points, and corrects the points themselves. */
export async function correctPings(db: Database, tripId: string, pings: PingRow[]): Promise<void> {
  await db.delete(stopEvents).where(eq(stopEvents.tripId, tripId));
  for (let start = 0; start < pings.length; start += 1000) {
    await db
      .insert(positionPings)
      .values(
        pings
          .slice(start, start + 1000)
          .map((ping) => ({ ...ping, tripId, receivedAt: ping.recordedAt })),
      )
      .onConflictDoUpdate({
        target: positionPings.id,
        set: { distanceM: sql`excluded.distance_m`, rejectedReason: sql`excluded.rejected_reason` },
      });
  }
}

/** Stores a batch and what it meant, in one transaction with the caller's lock on the trip. */
export async function saveProgress(
  db: Database,
  tripId: string,
  change: { progress: TripProgress; pings: PingRow[]; events: StopEvent[]; heardAt: Date },
): Promise<void> {
  const { progress, pings, events, heardAt } = change;
  await updateTrip(db, tripId, { progress, lastHeardAt: heardAt });
  if (pings.length > 0) {
    await db
      .insert(positionPings)
      .values(pings.map((ping) => ({ ...ping, tripId, receivedAt: heardAt })))
      .onConflictDoNothing();
  }
  if (events.length > 0) {
    await db
      .insert(stopEvents)
      .values(
        events.map(({ stopIndex, kind, atMs, gapMs }) => ({
          tripId,
          seq: stopIndex,
          kind,
          at: new Date(atMs),
          gapS: gapMs / 1000,
        })),
      )
      // A stop counts once in a trip, also after the driver has gone back.
      .onConflictDoNothing();
  }
}

export async function listStopEvents(db: Database, tripIds: string[]) {
  if (tripIds.length === 0) return [];
  return db
    .select({
      tripId: stopEvents.tripId,
      seq: stopEvents.seq,
      kind: stopEvents.kind,
      at: stopEvents.at,
      gapS: stopEvents.gapS,
    })
    .from(stopEvents)
    .where(inArray(stopEvents.tripId, tripIds))
    .orderBy(asc(stopEvents.seq));
}
