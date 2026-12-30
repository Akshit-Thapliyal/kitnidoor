import type { FastifyInstance } from 'fastify';
import { AppError } from '../errors.ts';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isSameSite(origin: string, host: string): boolean {
  return URL.canParse(origin) && new URL(origin).host === host;
}

/** Stops another website from using a visitor's session to change something here. */
export function registerOriginCheck(app: FastifyInstance): void {
  app.addHook('onRequest', (request, _reply, done) => {
    const { origin, cookie } = request.headers;
    // Browsers send Origin with every change. Only a non-browser client, such as the Android app,
    // leaves it out, and that never uses a cookie.
    // A WebSocket opens with GET, but it reads with the visitor's session, so it is checked too.
    const isSafe = SAFE_METHODS.has(request.method) && !request.headers.upgrade;
    const allowed = isSafe || (origin ? isSameSite(origin, request.host) : !cookie);
    done(allowed ? undefined : new AppError(403, 'wrong_origin', 'This request was blocked.'));
  });
}
