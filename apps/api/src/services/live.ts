import { headingAtDeg, nextDeparture, predictByDistance } from '@kitnidoor/eta';
import {
  freshnessOf,
  type LiveLine,
  type LiveOrg,
  type LiveTrip,
  type RouteDetail,
} from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { notFound } from '../errors.ts';
import { findByStatus, listDepartures, listRouteStops } from '../repositories/routes.ts';
import {
  describeTrip,
  listActiveTrips,
  listStopEvents,
  type TripRow,
} from '../repositories/trips.ts';
import { measureRoute, type MeasuredRoute } from './trips.ts';

export async function getRouteDetail(
  db: Database,
  org: { id: string; timeZone: string },
  lineId: string,
  now: Date,
): Promise<RouteDetail> {
  const route = await findByStatus(db, org.id, lineId, 'published');
  if (!route) throw notFound('This route');
  const [stops, departures] = await Promise.all([
    listRouteStops(db, org.id, route.id),
    listDepartures(db, org.id, route.id),
  ]);
  const { name, code, color, lengthM, path } = route;
  return {
    id: lineId,
    name,
    code,
    color,
    lengthM,
    path,
    stops: stops.map((stop) => ({ ...stop, distanceM: stop.distanceM ?? 0 })),
    timeZone: org.timeZone,
    nextDepartureAt: nextDeparture(departures, now, org.timeZone)?.toISOString() ?? null,
  };
}

function describePosition({ progress }: TripRow, { line }: MeasuredRoute, now: Date) {
  const { lastFix, distanceM, offRouteSinceMs } = progress;
  const isOffRoute = offRouteSinceMs !== null;
  return {
    position: lastFix && {
      location: [lastFix.location[0], lastFix.location[1]] as [number, number],
      headingDeg: isOffRoute || distanceM === null ? null : headingAtDeg(line, distanceM),
      ageS: Math.max(0, (now.getTime() - lastFix.atMs) / 1000),
    },
    distanceM,
    isOffRoute,
  };
}

function predictArrivals(
  { progress }: TripRow,
  { stops }: MeasuredRoute,
  now: Date,
): LiveTrip['arrivals'] {
  const { lastFix, distanceM, distanceAtMs, offRouteSinceMs } = progress;
  if (!lastFix || distanceM === null || distanceAtMs === null) return [];
  // Old data and unknown roads give numbers that look exact and are wrong. Say nothing instead.
  if (freshnessOf((now.getTime() - lastFix.atMs) / 1000) === 'lost') return [];
  if (offRouteSinceMs !== null) return [];
  const measuredAgoS = Math.max(0, (now.getTime() - distanceAtMs) / 1000);
  return predictByDistance(stops, distanceM, measuredAgoS).flatMap(({ stopIndex, ...times }) => {
    const stop = stops[stopIndex];
    return stop ? [{ stopId: stop.id, ...times }] : [];
  });
}

/** What riders of one route see. It never says who is driving. */
export async function getLiveLine(
  db: Database,
  orgId: string,
  lineId: string,
  now: Date,
): Promise<LiveLine> {
  const active = await listActiveTrips(db, orgId, lineId);
  const events = await listStopEvents(
    db,
    active.map((trip) => trip.id),
  );
  const trips = await Promise.all(
    active.map(async (trip): Promise<LiveTrip> => {
      const route = await measureRoute(db, orgId, trip.routeId);
      return {
        id: trip.id,
        vehicle: trip.vehicle,
        ...describePosition(trip, route, now),
        arrivals: predictArrivals(trip, route, now),
        passed: events.flatMap(({ tripId, seq, kind, at }) => {
          const stop = route.stops[seq];
          return tripId === trip.id && kind === 'arrived' && stop
            ? [{ stopId: stop.id, at: at.toISOString() }]
            : [];
        }),
      };
    }),
  );
  return { trips };
}

/** What dispatchers see: every bus that is out. */
export async function getLiveOrg(db: Database, orgId: string, now: Date): Promise<LiveOrg> {
  const active = await listActiveTrips(db, orgId);
  return {
    trips: await Promise.all(
      active.map(async (trip) => ({
        id: trip.id,
        vehicle: trip.vehicle,
        ...describePosition(trip, await measureRoute(db, orgId, trip.routeId), now),
        trip: describeTrip(trip),
      })),
    ),
  };
}
