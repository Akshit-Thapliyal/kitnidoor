import type { Coordinates } from '@kitnidoor/shared';
import sample from '../db/sample-route.json' with { type: 'json' };
import type { Database } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { countRoutes, insertRoute } from '../repositories/routes.ts';

const MAX_ROUTES = 50;

/** Adds an invented route, clearly named as a sample, so a new workspace has something to try. */
export async function addSampleRoute(db: Database, orgId: string): Promise<{ id: string }> {
  if ((await countRoutes(db, orgId)) >= MAX_ROUTES) {
    throw new AppError(409, 'too_many_routes', 'This workspace has the most routes allowed.');
  }
  const id = await insertRoute(db, orgId, {
    name: sample.name,
    code: sample.code,
    color: sample.color,
    path: sample.path as Coordinates[],
    stops: sample.stops as { name: string; location: Coordinates }[],
  });
  return { id };
}
