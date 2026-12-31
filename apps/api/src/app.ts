import { existsSync } from 'node:fs';
import path from 'node:path';
import cookie from '@fastify/cookie';
import helmet from '@fastify/helmet';
import websocket from '@fastify/websocket';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyInstance } from 'fastify';
import type { Config } from './config.ts';
import type { Database } from './db/client.ts';
import { loggable, registerErrorHandler } from './errors.ts';
import { healthRoutes } from './routes/health.ts';
import { authRoutes } from './routes/auth.ts';
import { linkRoutes } from './routes/links.ts';
import { orgRoutes } from './routes/orgs.ts';
import { cityRoutes } from './routes/city.ts';
import { demoRoutes } from './routes/demo.ts';
import { riderRoutes } from './routes/rider.ts';
import { TRUSTED_PROXIES } from './security/proxies.ts';
import { SessionStore } from './security/sessions.ts';
import { registerOriginCheck } from './security/origin.ts';
import { keepTidy } from './services/housekeeping.ts';
import { LiveHub } from './services/hub.ts';
import { webPushSender } from './services/push.ts';
import { watchTrips } from './services/watch.ts';

const MAP_HOST = 'https://tiles.openfreemap.org';
// Draws a line along the roads, when a dispatcher asks for it.
/**
 * For each address. High, because a whole school or a mobile network can share one. Whatever is
 * worth attacking, such as logging in, has its own low limit.
 */
const MAX_REQUESTS_PER_MINUTE = 3000;
/** Everything else can lead to a school, so search engines are asked to leave it out. */
const PUBLIC_PAGES = new Set([
  '/',
  '/accuracy',
  '/dehradun',
  '/dehradun/ride',
  '/demo',
  '/r/demo',
  '/robots.txt',
]);
const ROUTING_HOST = 'https://routing.openstreetmap.de';
const webDist = path.resolve(import.meta.dirname, '../../web/dist');

export async function buildApp(db: Database, config: Config): Promise<FastifyInstance> {
  const app = Fastify({
    logger: { level: config.LOG_LEVEL },
    bodyLimit: 64 * 1024,
    trustProxy: config.NODE_ENV === 'production' ? TRUSTED_PROXIES : false,
  });
  registerErrorHandler(app);
  app.addHook('onRequest', (request, reply, done) => {
    const [page = ''] = request.url.split('?');
    const isPublic = PUBLIC_PAGES.has(page) || page.startsWith('/assets/');
    if (!isPublic) reply.header('x-robots-tag', 'noindex');
    done();
  });
  // Android puts a content type on every POST, even without a body. There is nothing to read then.
  app.addHook('onRequest', (request, _reply, done) => {
    if (request.headers['content-length'] === '0') delete request.headers['content-type'];
    done();
  });
  // First, because it closes only the refused sockets that it has already seen.
  await app.register(websocket, { options: { maxPayload: 1024 } });

  await app.register(helmet, {
    contentSecurityPolicy: {
      directives: {
        defaultSrc: ["'self'"],
        connectSrc: ["'self'", MAP_HOST, ROUTING_HOST],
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
  await app.register(rateLimit, {
    max: MAX_REQUESTS_PER_MINUTE,
    timeWindow: '1 minute',
    // Files cost almost nothing to send, and one page needs more than ten of them.
    allowList: ({ url }) => !url.startsWith('/api/') && !url.startsWith('/health'),
  });

  healthRoutes(app, db);
  await app.register(cookie);
  registerOriginCheck(app);
  const sessions = new SessionStore(db, config.NODE_ENV === 'production');
  const logProblem = (error: unknown) => app.log.error({ err: loggable(error) }, 'Live updates');
  const hub = new LiveHub(logProblem);
  const push = webPushSender(db);
  const stopTidying = keepTidy(db, hub, logProblem);
  const stopWatching = watchTrips(db, hub, push, logProblem);
  // Before the server waits for open connections to end, so that it does not wait for these.
  app.addHook('preClose', (done) => {
    stopTidying();
    stopWatching();
    hub.close();
    done();
  });
  authRoutes(app, db, sessions);
  linkRoutes(app, db, sessions);
  cityRoutes(app, db);
  demoRoutes(app, hub);
  riderRoutes(app, db, sessions, hub, push);
  await orgRoutes(app, db, sessions, hub);

  const hasWebBuild = existsSync(path.join(webDist, 'index.html'));
  if (hasWebBuild) {
    await app.register(fastifyStatic, {
      root: webDist,
      setHeaders: (reply, file) => {
        // The address of a built file changes with its content, so a browser may keep it for good.
        // Map files are always asked for with their version.
        const isBuilt = ['assets', 'map'].includes(
          path.relative(webDist, file).split(path.sep)[0] ?? '',
        );
        reply.header('cache-control', isBuilt ? 'public, max-age=31536000, immutable' : 'no-cache');
      },
    });
  }
  app.setNotFoundHandler((request, reply) => {
    // Page addresses such as /routes/123 are handled in the browser, so they all get index.html.
    const isRead = request.method === 'GET' || request.method === 'HEAD';
    if (hasWebBuild && isRead && !request.url.startsWith('/api')) {
      return reply.sendFile('index.html');
    }
    return reply
      .status(404)
      .send({ error: { code: 'not_found', message: 'This address does not exist.' } });
  });
  return app;
}
