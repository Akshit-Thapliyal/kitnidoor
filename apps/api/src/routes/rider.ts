import type { RiderHome } from '@kitnidoor/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { AppError, notFound } from '../errors.ts';
import { findMemberRole, findOrganization } from '../repositories/organizations.ts';
import { listAccess } from '../repositories/route-access.ts';
import { listPublishedRoutes } from '../repositories/routes.ts';
import type { SessionStore } from '../security/sessions.ts';
import type { LiveHub } from '../services/hub.ts';
import { getLiveLine, getRouteDetail } from '../services/live.ts';

declare module 'fastify' {
  interface FastifyRequest {
    watched: { org: { id: string; timeZone: string }; lineId: string } | null;
  }
}

const homeParams = z.object({ slug: z.string().max(60) });
const routeParams = homeParams.extend({ routeId: z.uuid() });

export function riderRoutes(
  app: FastifyInstance,
  db: Database,
  sessions: SessionStore,
  hub: LiveHub,
): void {
  app.decorateRequest('watched', null);

  /** Anyone may read a public workspace. A private one looks missing to everyone but its members. */
  async function openWorkspace(request: FastifyRequest, slug: string) {
    const org = await findOrganization(db, slug);
    if (!org) throw notFound('This page');
    if (org.visibility === 'public') return { org, onlyLines: undefined };
    const user = await sessions.findUser(request);
    const role = user && (await findMemberRole(db, org.id, user.id));
    if (!role) throw notFound('This page');
    // Parents see only the routes they were given.
    const onlyLines = role === 'parent' ? await listAccess(db, org.id, user.id) : undefined;
    return { org, onlyLines };
  }

  app.get('/api/rider/:slug', async (request): Promise<RiderHome> => {
    const { org, onlyLines } = await openWorkspace(request, homeParams.parse(request.params).slug);
    const { slug, name, kind, visibility } = org;
    const routes = await listPublishedRoutes(db, org.id, onlyLines);
    return {
      org: { slug, name, kind, visibility },
      routes: routes.map(({ versionId, ...route }) => route),
    };
  });

  async function openRoute(request: FastifyRequest) {
    const { slug, routeId } = routeParams.parse(request.params);
    const { org, onlyLines } = await openWorkspace(request, slug);
    if (onlyLines && !onlyLines.includes(routeId)) throw notFound('This route');
    return { org, lineId: routeId };
  }

  app.get('/api/rider/:slug/routes/:routeId', async (request) => {
    const { org, lineId } = await openRoute(request);
    return getRouteDetail(db, org, lineId, new Date());
  });

  /** One address, read once over HTTP or continuously over a WebSocket. */
  app.route({
    method: 'GET',
    url: '/api/rider/:slug/routes/:routeId/live',
    preValidation: async (request) => {
      // Checked here for both ways, so a refused socket is never opened.
      const { org, lineId } = await openRoute(request);
      request.watched = { org, lineId };
    },
    handler: (request) => {
      const { org, lineId } = watchedBy(request);
      return getLiveLine(db, org, lineId, new Date());
    },
    wsHandler: (socket, request) => {
      const { org, lineId } = watchedBy(request);
      hub.watch(socket, {
        orgId: org.id,
        lineId,
        address: request.ip,
        isAllowed: () =>
          openRoute(request).then(
            () => true,
            (error: unknown) => {
              if (error instanceof AppError) return false;
              throw error;
            },
          ),
        read: () => getLiveLine(db, org, lineId, new Date()),
      });
    },
  });
}

function watchedBy(request: FastifyRequest) {
  if (!request.watched) throw new Error('The route was not checked');
  return request.watched;
}
