import {
  MAX_ACCURACY_M,
  type NewPosition,
  type PositionResult,
  type RouteDetail,
} from '@kitnidoor/shared';
import { nextDeparture } from '@kitnidoor/eta';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { findLatestPosition, insertPosition } from '../repositories/positions.ts';
import { findByStatus, listDepartures, listRouteStops } from '../repositories/routes.ts';

const MAX_CLOCK_LEAD_MS = 60_000;

export async function getRouteDetail(
  db: Database,
  org: { id: string; timeZone: string },
  lineId: string,
  now: Date,
): Promise<RouteDetail> {
  const route = await findByStatus(db, org.id, lineId, 'published');
  if (!route) throw notFound('This route');
  const [stops, departures, latest] = await Promise.all([
    listRouteStops(db, org.id, route.id),
    listDepartures(db, org.id, route.id),
    findLatestPosition(db, org.id, route.id),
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
    latestPosition: latest
      ? {
          ...latest,
          recordedAt: latest.recordedAt.toISOString(),
          ageS: Math.max(0, (now.getTime() - latest.recordedAt.getTime()) / 1000),
        }
      : null,
  };
}

export async function recordPosition(
  db: Database,
  orgId: string,
  lineId: string,
  position: NewPosition,
  now: Date,
): Promise<PositionResult> {
  if (new Date(position.recordedAt).getTime() > now.getTime() + MAX_CLOCK_LEAD_MS) {
    // A point from the future would stay "latest" and hide every real one after it.
    throw new AppError(
      400,
      'clock_ahead',
      'The clock on this phone is ahead. Set it to automatic.',
    );
  }
  const route = await findByStatus(db, orgId, lineId, 'published');
  if (!route) throw notFound('This route');
  if (position.accuracyM > MAX_ACCURACY_M) return { accepted: false, reason: 'low_accuracy' };
  const isNew = await insertPosition(db, route.id, position);
  return isNew ? { accepted: true } : { accepted: false, reason: 'duplicate' };
}
