import { sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { Database } from '../db/client.ts';

export function healthRoutes(app: FastifyInstance, db: Database): void {
  // The host calls this every few seconds. It must not touch the database, or the free database
  // would never sleep and would use up its monthly hours.
  app.get('/health/live', () => ({ status: 'ok' }));

  app.get('/health', async (request, reply) => {
    try {
      await db.select({ ok: sql`1` }).from(sql`(SELECT 1) AS probe`);
      return { status: 'ok' };
    } catch (error) {
      request.log.error({ err: error }, 'Health check could not reach the database');
      return reply.status(503).send({ status: 'database_unavailable' });
    }
  });
}
