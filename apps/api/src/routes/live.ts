import { createHash, timingSafeEqual } from 'node:crypto';
import { newPositionSchema } from '@kitnidoor/shared';
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { AppError } from '../errors.ts';
import { listRoutes } from '../repositories/routes.ts';
import { getRouteDetail, recordPosition } from '../services/live.ts';

const params = z.object({ routeId: z.uuid() });

const digest = (value: string) => createHash('sha256').update(value).digest();

/** Comparing fixed-length hashes takes the same time however much of the guess is right. */
function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

export function liveRoutes(app: FastifyInstance, db: Database, driverToken: string): void {
  app.get('/api/routes', async () => ({ routes: await listRoutes(db) }));

  app.get('/api/routes/:routeId', (request) =>
    getRouteDetail(db, params.parse(request.params).routeId, new Date()),
  );

  app.post('/api/routes/:routeId/positions', async (request) => {
    const given = request.headers.authorization?.replace(/^Bearer /, '') ?? '';
    if (!sameSecret(given, driverToken)) {
      throw new AppError(401, 'wrong_code', 'The driver code is missing or wrong.');
    }
    const { routeId } = params.parse(request.params);
    return recordPosition(db, routeId, newPositionSchema.parse(request.body), new Date());
  });
}
