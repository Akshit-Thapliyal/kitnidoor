import { measureLine, placeStops } from '@kitnidoor/eta';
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

/** Explains the first thing that stops this route from being published. */
function checkReady({ path, stops, departures }: RouteDraft): void {
  const refuse = (message: string) => new AppError(422, 'route_not_ready', message);
  const line = measureLine(path);
  if (path.length < 2 || line.lengthM < 1) throw refuse('Draw the route line first.');
  if (stops.length < 2) throw refuse('Add at least 2 stops.');
  const placed = placeStops(
    line,
    stops.map((stop) => stop.location),
  );
  if (!placed.ok) {
    const name = stops[placed.index]?.name ?? '';
    throw refuse(
      placed.problem === 'too_far'
        ? `"${name}" is ${Math.round(placed.offsetM)} m from the line. Stops must be within 75 m.`
        : `"${name}" is not further along the line than the stop before it.`,
    );
  }
  const times = stops.flatMap((stop) => stop.plannedOffsetS ?? []);
  if (times.length > 0 && times.length < stops.length) {
    throw refuse('Give every stop a planned time, or none of them.');
  }
  if (times.length > 0 && times[0] !== 0) throw refuse('The first stop must be at 0 minutes.');
  if (times.some((time, index) => index > 0 && time <= (times[index - 1] ?? 0))) {
    throw refuse('Each stop must be later than the one before it.');
  }
  if (departures.length > 0 && times.length === 0) {
    throw refuse('Departures need a planned time for each stop.');
  }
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
    checkReady(draft);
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
