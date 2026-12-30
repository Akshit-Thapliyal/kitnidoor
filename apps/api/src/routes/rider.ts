import type { RiderHome } from '@kitnidoor/shared';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Database } from '../db/client.ts';
import { notFound } from '../errors.ts';
import { findMemberRole, findOrganization } from '../repositories/organizations.ts';
import { listAccess } from '../repositories/route-access.ts';
import { listPublishedRoutes } from '../repositories/routes.ts';
import type { SessionStore } from '../security/sessions.ts';
import { getRouteDetail } from '../services/live.ts';

const homeParams = z.object({ slug: z.string().max(60) });
const routeParams = homeParams.extend({ routeId: z.uuid() });

export function riderRoutes(app: FastifyInstance, db: Database, sessions: SessionStore): void {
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
    return {
      org: { slug, name, kind, visibility },
      routes: await listPublishedRoutes(db, org.id, onlyLines),
    };
  });

  app.get('/api/rider/:slug/routes/:routeId', async (request) => {
    const { slug, routeId } = routeParams.parse(request.params);
    const { org, onlyLines } = await openWorkspace(request, slug);
    if (onlyLines && !onlyLines.includes(routeId)) throw notFound('This route');
    return getRouteDetail(db, org, routeId, new Date());
  });
}
