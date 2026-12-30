import {
  MAX_ACCURACY_M,
  type NewPosition,
  type PositionResult,
  type RouteDetail,
} from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { findLatestPosition, insertPosition } from '../repositories/positions.ts';
import { findRoute, listRouteStops } from '../repositories/routes.ts';

const MAX_CLOCK_LEAD_MS = 60_000;

export async function getRouteDetail(
  db: Database,
  orgId: string,
  routeId: string,
  now: Date,
): Promise<RouteDetail> {
  const route = await findRoute(db, orgId, routeId);
  if (!route) throw notFound('This route');
  const [stops, latest] = await Promise.all([
    listRouteStops(db, orgId, routeId),
    findLatestPosition(db, orgId, routeId),
  ]);
  return {
    ...route,
    stops,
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
  routeId: string,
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
  if (!(await findRoute(db, orgId, routeId))) throw notFound('This route');
  if (position.accuracyM > MAX_ACCURACY_M) return { accepted: false, reason: 'low_accuracy' };
  const isNew = await insertPosition(db, routeId, position);
  return isNew ? { accepted: true } : { accepted: false, reason: 'duplicate' };
}
