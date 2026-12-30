import { existsSync } from 'node:fs';
import path from 'node:path';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import type { Database } from './db/client.ts';
import { registerErrorHandler } from './errors.ts';
import { healthRoutes } from './routes/health.ts';
import { liveRoutes } from './routes/live.ts';

const MAP_HOST = 'https://tiles.openfreemap.org';
const webDist = path.resolve(import.meta.dirname, '../../web/dist');

export async function buildApp(db: Database, config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 64 * 1024,
    // Render's proxies reach us from private addresses, so only those may say who the visitor is.
    // Trusting every proxy would let anyone fake an address and dodge the rate limit.
    trustProxy: config.NODE_ENV === 'production' ? ['loopback', 'linklocal', 'uniquelocal'] : false,
  });
  registerErrorHandler(app);

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", MAP_HOST],
        imgSrc: ["'self'", 'data:', 'blob:', MAP_HOST],
        // MapLibre draws the map in a background worker made from a blob, and sets inline styles.
        workerSrc: ["'self'", 'blob:'],
        styleSrc: ["'self'", "'unsafe-inline'"],
        // Only the live site has HTTPS. Forcing it locally would break testing over Wi-Fi.
        upgradeInsecureRequests: config.NODE_ENV === 'production' ? [] : null,
      },
    },
    // OpenStreetMap-based tile hosts expect to see which site is asking.
    referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
  });
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  healthRoutes(app, db);
  liveRoutes(app, db, config.DRIVER_TOKEN);

  const hasWebBuild = existsSync(path.join(webDist, 'index.html'));
  if (hasWebBuild) await app.register(fastifyStatic, { root: webDist });
  app.setNotFoundHandler((request, reply) => {
    // Page addresses such as /routes/123 are handled in the browser, so they all get index.html.
    if (hasWebBuild && request.method === 'GET' && !request.url.startsWith('/api')) {
      return reply.sendFile('index.html');
    }
    return reply
      .status(404)
      .send({ error: { code: 'not_found', message: 'This address does not exist.' } });
  });
  return app;
}
