import {
  advanceTrip,
  departuresBetween,
  localDate,
  measureLine,
  newTrip,
  type Line,
  type PlannedStop,
  type StopEvent,
} from '@kitnidoor/eta';
import {
  SILENT_TRIP_MS,
  type BatchResult,
  type DriverHome,
  type NewPosition,
  type NewTrip,
  type Trip,
  type TripDetail,
  type TripPage,
} from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { describeIncident, listIncidents } from '../repositories/incidents.ts';
import { lockOrganization } from '../repositories/organizations.ts';
import {
  findByStatus,
  findVersion,
  listDepartures,
  listPublishedRoutes,
  listRouteStops,
} from '../repositories/routes.ts';
import {
  describeTrip,
  endSilentTrips,
  endTripRow,
  findActiveTripOf,
  findConflict,
  findTrip,
  insertTrip,
  correctPings,
  listKnownPings,
  listPings,
  listStopEvents,
  listTrips,
  lockTrip,
  saveProgress,
  updateTrip,
  type PingRow,
} from '../repositories/trips.ts';
import { findVehicle, listVehicles } from '../repositories/vehicles.ts';
import type { LiveHub } from './hub.ts';
import { forgetModels } from './predictions.ts';

const MAX_CLOCK_LEAD_MS = 60_000;
/** A driver may start this long before or after the time on the timetable. */
const DEPARTURE_WINDOW_MS = 2 * 60 * 60 * 1000;
/** After a longer silence, a phone that comes back is on a new trip. */
const MAX_REVIVAL_MS = 2 * 60 * 60 * 1000;
const PAGE_SIZE = 30;

interface Org {
  orgId: string;
  name: string;
  timeZone: string;
}

export interface MeasuredRoute {
  lineId: string;
  line: Line;
  stops: (PlannedStop & { id: string; name: string })[];
}

/** Published versions never change, so a measured route stays right for as long as it is kept. */
const measured = new Map<string, MeasuredRoute>();
const MAX_MEASURED = 200;

export async function measureRoute(
  db: Database,
  orgId: string,
  routeId: string,
): Promise<MeasuredRoute> {
  const known = measured.get(routeId);
  if (known) return known;
  const route = await findVersion(db, orgId, routeId);
  if (!route) throw notFound('This route');
  const stops = await listRouteStops(db, orgId, routeId);
  const result = {
    lineId: route.lineId,
    line: measureLine(route.path),
    stops: stops.map(({ id, name, distanceM, plannedOffsetS }) => ({
      id,
      name,
      distanceM: distanceM ?? 0,
      plannedOffsetS,
    })),
  };
  const [oldest] = measured.keys();
  if (measured.size >= MAX_MEASURED && oldest) measured.delete(oldest);
  measured.set(routeId, result);
  return result;
}

const departuresNear = (
  departures: Parameters<typeof departuresBetween>[0],
  now: Date,
  timeZone: string,
) =>
  departuresBetween(
    departures,
    new Date(now.getTime() - DEPARTURE_WINDOW_MS),
    new Date(now.getTime() + DEPARTURE_WINDOW_MS),
    timeZone,
  );

export async function getDriverHome(
  db: Database,
  org: Org,
  driverId: string,
  now: Date,
): Promise<DriverHome> {
  const [routes, vehicles, activeTrip] = await Promise.all([
    listPublishedRoutes(db, org.orgId),
    listVehicles(db, org.orgId),
    findActiveTripOf(db, org.orgId, driverId),
  ]);
  return {
    orgName: org.name,
    timeZone: org.timeZone,
    routes: await Promise.all(
      routes.map(async ({ id: lineId, versionId, name, code, color }) => {
        const departures = await listDepartures(db, org.orgId, versionId);
        const near = departuresNear(departures, now, org.timeZone);
        return { lineId, name, code, color, departures: near.map((at) => at.toISOString()) };
      }),
    ),
    vehicles: vehicles
      .filter((vehicle) => !vehicle.archived)
      .map(({ id, label }) => ({ id, label })),
    activeTrip: activeTrip ? describeTrip(activeTrip) : null,
  };
}

const vehicleBusy = () =>
  new AppError(409, 'vehicle_busy', 'This vehicle is on another trip. Choose another one.');

export async function startTrip(
  db: Database,
  hub: LiveHub,
  org: Org,
  driverId: string,
  input: NewTrip,
  now: Date,
): Promise<Trip> {
  const { orgId, timeZone } = org;
  const trip = await db.transaction(async (tx) => {
    // Two phones that start with the same bus at the same moment must not both succeed.
    await lockOrganization(tx, orgId);
    await endSilentTrips(tx, new Date(now.getTime() - SILENT_TRIP_MS), now, orgId);
    const route = await findByStatus(tx, orgId, input.lineId, 'published');
    if (!route) throw notFound('This route');
    const vehicle = await findVehicle(tx, orgId, input.vehicleId);
    if (!vehicle || vehicle.archived) throw notFound('This vehicle');
    const conflict = await findConflict(tx, orgId, vehicle.id, driverId);
    if (conflict === 'vehicle') throw vehicleBusy();
    if (conflict === 'driver') {
      throw new AppError(409, 'already_driving', 'You are already on a trip. End it first.');
    }
    const plannedStartAt = input.plannedStartAt ? new Date(input.plannedStartAt) : null;
    if (plannedStartAt) {
      const departures = await listDepartures(tx, orgId, route.id);
      const offered = departuresNear(departures, now, timeZone);
      if (!offered.some((at) => at.getTime() === plannedStartAt.getTime())) {
        throw new AppError(409, 'no_such_departure', 'This departure is not on the timetable now.');
      }
    }
    const id = await insertTrip(tx, {
      orgId,
      routeId: route.id,
      vehicleId: vehicle.id,
      driverId,
      plannedStartAt,
      serviceDate: localDate(plannedStartAt ?? now, timeZone),
      startedAt: now,
      lastHeardAt: now,
      progress: newTrip(),
    });
    const saved = await findTrip(tx, orgId, id);
    if (!saved) throw new Error('The new trip was not saved');
    return describeTrip(saved);
  });
  hub.publish(orgId, trip.lineId);
  return trip;
}

/** Drivers can end their own trip, and dispatchers any trip. */
export async function endTrip(
  db: Database,
  hub: LiveHub,
  orgId: string,
  tripId: string,
  by: { userId: string; isPlanner: boolean },
  now: Date,
): Promise<void> {
  const trip = await db.transaction(async (tx) => {
    const locked = await lockTrip(tx, orgId, tripId);
    const isDriver = locked?.driverId === by.userId;
    if (!locked || !(isDriver || by.isPlanner)) throw notFound('This trip');
    // Ending twice is harmless, because the first answer may have been lost on the way.
    if (!locked.endedAt) await endTripRow(tx, tripId, isDriver ? 'driver' : 'dispatcher', now);
    return findTrip(tx, orgId, tripId);
  });
  if (!trip) return;
  forgetModels(trip.lineId);
  hub.publish(orgId, trip.lineId);
}

export async function recordPoints(
  db: Database,
  hub: LiveHub,
  orgId: string,
  driverId: string,
  tripId: string,
  points: NewPosition[],
  now: Date,
): Promise<BatchResult> {
  const newestMs = Math.max(...points.map((point) => Date.parse(point.recordedAt)));
  if (newestMs > now.getTime() + MAX_CLOCK_LEAD_MS) {
    // A point from the future would stay the newest and hide every real one after it.
    throw new AppError(
      400,
      'clock_ahead',
      'The clock on this phone is ahead. Set it to automatic.',
    );
  }
  const { result, lineId } = await db.transaction(async (tx) => {
    const trip = await lockTrip(tx, orgId, tripId);
    if (!trip || trip.driverId !== driverId) throw notFound('This trip');
    if (trip.endedAt) {
      // A phone without signal looks silent. If it comes back in time, the trip goes on. Its oldest
      // points come first, so their age says nothing.
      const canRevive =
        trip.endReason === 'silent' && now.getTime() - trip.lastHeardAt.getTime() < MAX_REVIVAL_MS;
      const conflict =
        canRevive && (await findConflict(tx, orgId, trip.vehicleId, driverId)) !== null;
      if (!canRevive || conflict) {
        throw new AppError(409, 'trip_ended', 'This trip has ended.');
      }
      await updateTrip(tx, tripId, { endedAt: null, endReason: null });
    }

    const route = await measureRoute(tx, orgId, trip.routeId);
    const stopsM = route.stops.map((stop) => stop.distanceM);
    const known = await listKnownPings(
      tx,
      tripId,
      points.map(({ id, recordedAt }) => ({ id, recordedAt: new Date(recordedAt) })),
    );
    const knownKeys = new Set(known.flatMap((ping) => [ping.id, ping.recordedAt.getTime()]));
    const fresh = points
      .filter(({ id, recordedAt }) => !knownKeys.has(id) && !knownKeys.has(Date.parse(recordedAt)))
      // Location from before the driver pressed Start is none of our business.
      .filter(
        ({ recordedAt }) => Date.parse(recordedAt) >= trip.startedAt.getTime() - MAX_CLOCK_LEAD_MS,
      )
      .map((point): PingRow => ({
        ...point,
        recordedAt: new Date(point.recordedAt),
        distanceM: null,
        rejectedReason: null,
      }));

    const lastMs = trip.progress.lastFix?.atMs ?? -Infinity;
    // After a time without signal, Android may send where the bus is now before where it was. Then
    // the trip is worked out again from its start, or the stops in between would be lost.
    const isLate = fresh.some(({ recordedAt }) => recordedAt.getTime() < lastMs);
    const earlier = isLate ? await listPings(tx, tripId) : [];
    let progress = isLate ? newTrip() : trip.progress;
    const events: StopEvent[] = [];
    const inOrder = [...earlier, ...fresh].sort((x, y) => +x.recordedAt - +y.recordedAt);
    const changed = new Set<PingRow>();
    for (const ping of inOrder) {
      const { location, accuracyM, recordedAt } = ping;
      const fix = { location, accuracyM, atMs: recordedAt.getTime() };
      const step = advanceTrip(route.line, stopsM, progress, fix);
      progress = step.progress;
      events.push(...step.events);
      const distanceM = step.rejected ? null : progress.distanceM;
      if (ping.distanceM !== distanceM || ping.rejectedReason !== step.rejected) changed.add(ping);
      ping.distanceM = distanceM;
      ping.rejectedReason = step.rejected;
    }
    if (isLate)
      await correctPings(
        tx,
        tripId,
        earlier.filter((ping) => changed.has(ping)),
      );
    const pings = fresh;
    await saveProgress(tx, tripId, { progress, pings, events, heardAt: now });
    return {
      lineId: route.lineId,
      result: {
        used: pings.filter((ping) => !ping.rejectedReason).length,
        isWeak: pings.length > 0 && pings.every((p) => p.rejectedReason === 'low_accuracy'),
      },
    };
  });
  hub.publish(orgId, lineId);
  return result;
}

export async function getTripPage(db: Database, org: Org, page: number): Promise<TripPage> {
  const { orgId, timeZone } = org;
  const rows = await listTrips(db, orgId, {
    limit: PAGE_SIZE + 1,
    offset: (page - 1) * PAGE_SIZE,
  });
  return {
    timeZone,
    trips: rows.slice(0, PAGE_SIZE).map(describeTrip),
    hasMore: rows.length > PAGE_SIZE,
  };
}

export async function getTrip(db: Database, org: Org, tripId: string): Promise<TripDetail> {
  const { orgId, timeZone } = org;
  const trip = await findTrip(db, orgId, tripId);
  if (!trip) throw notFound('This trip');
  const [{ stops }, events, incidents] = await Promise.all([
    measureRoute(db, orgId, trip.routeId),
    listStopEvents(db, [tripId]),
    listIncidents(db, [tripId]),
  ]);
  const timeOf = (seq: number, kind: 'arrived' | 'departed') =>
    events.find((event) => event.seq === seq && event.kind === kind)?.at.toISOString() ?? null;
  return {
    ...describeTrip(trip),
    timeZone,
    incidents: incidents.map(describeIncident),
    stops: stops.map(({ name }, seq) => ({
      name,
      arrivedAt: timeOf(seq, 'arrived'),
      departedAt: timeOf(seq, 'departed'),
    })),
  };
}
