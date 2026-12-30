import { findRouteProblem, measureLine, placeStops } from '@kitnidoor/eta';
import type { NewRouteInput, RouteDraft, RouteVersion } from '@kitnidoor/shared';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { lockOrganization } from '../repositories/organizations.ts';
import {
  countLines,
  deleteRoute,
  findByStatus,
  findVersion,
  insertDraft,
  listDepartures,
  listRouteStops,
  lockLine,
  replaceDraft,
  setRouteStatus,
  type MeasuredDraft,
} from '../repositories/routes.ts';

const MAX_ROUTES = 50;
const missing = () => notFound('This route');

export async function getVersion(
  db: Database,
  orgId: string,
  routeId: string,
): Promise<RouteVersion> {
  const route = await findVersion(db, orgId, routeId);
  if (!route) throw missing();
  const stops = await listRouteStops(db, orgId, routeId);
  const { id, lineId, status, name, code, color, path } = route;
  return {
    id,
    lineId,
    status,
    name,
    code,
    color,
    path,
    stops: stops.map((stop) => ({
      name: stop.name,
      location: stop.location,
      plannedOffsetS: stop.plannedOffsetS,
    })),
    departures: await listDepartures(db, orgId, routeId),
  };
}

export function createRoute(
  db: Database,
  orgId: string,
  input: NewRouteInput,
): Promise<{ id: string }> {
  return db.transaction(async (tx) => {
    await lockOrganization(tx, orgId);
    if ((await countLines(tx, orgId)) >= MAX_ROUTES) {
      throw new AppError(409, 'too_many_routes', 'This workspace has the most routes allowed.');
    }
    return { id: await insertDraft(tx, orgId, input) };
  });
}

function measure(draft: RouteDraft): MeasuredDraft {
  const line = measureLine(draft.path);
  const placed = placeStops(
    line,
    draft.stops.map((stop) => stop.location),
  );
  return { ...draft, lengthM: line.lengthM, distancesM: placed.ok ? placed.distancesM : null };
}

/** Runs a change on a version after locking the route, so that two editors cannot mix their work. */
function changeVersion<T>(
  db: Database,
  orgId: string,
  routeId: string,
  expected: 'draft' | 'published',
  change: (tx: Database, version: RouteVersion) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    const found = await findVersion(tx, orgId, routeId);
    if (!found) throw missing();
    await lockLine(tx, orgId, found.lineId);
    const version = await getVersion(tx, orgId, routeId);
    if (version.status !== expected) {
      throw expected === 'draft'
        ? new AppError(
            409,
            'not_a_draft',
            'A published route cannot be changed. Edit a new version.',
          )
        : new AppError(409, 'not_published', 'Only a published route can do this.');
    }
    return change(tx, version);
  });
}

export const saveDraft = (db: Database, orgId: string, routeId: string, draft: RouteDraft) =>
  changeVersion(db, orgId, routeId, 'draft', (tx) =>
    replaceDraft(tx, orgId, routeId, measure(draft)),
  );

export const discardDraft = (db: Database, orgId: string, routeId: string) =>
  changeVersion(db, orgId, routeId, 'draft', (tx) => deleteRoute(tx, orgId, routeId));

export const publishDraft = (db: Database, orgId: string, routeId: string) =>
  changeVersion(db, orgId, routeId, 'draft', async (tx, draft) => {
    const problem = findRouteProblem(draft);
    if (problem) throw new AppError(422, 'route_not_ready', problem.message);
    const current = await findByStatus(tx, orgId, draft.lineId, 'published');
    if (current) await setRouteStatus(tx, orgId, current.id, 'retired');
    await setRouteStatus(tx, orgId, routeId, 'published');
  });

export const retireRoute = (db: Database, orgId: string, routeId: string) =>
  changeVersion(db, orgId, routeId, 'published', (tx) =>
    setRouteStatus(tx, orgId, routeId, 'retired'),
  );

/** Copies a published route into a draft. If there is a draft already, that one is continued. */
export const startNewVersion = (db: Database, orgId: string, routeId: string) =>
  changeVersion(db, orgId, routeId, 'published', async (tx, published) => {
    const existing = await findByStatus(tx, orgId, published.lineId, 'draft');
    if (existing) return { id: existing.id };
    const id = await insertDraft(tx, orgId, published, published.lineId);
    await replaceDraft(tx, orgId, id, measure(published));
    return { id };
  });
